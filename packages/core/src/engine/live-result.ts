import type { ShopSettings } from '../model/settings';
import type { SettlementLine } from '../model/schemas';
import { allocateAds } from './ads';
import type { CostResolver } from './costs';
import { estimatePending, settleRatioParts } from './finance';
import type { PendingFeeSource, ResultUnavailableReason } from './finance';
import type { LiveReport } from './lives';
import { orderKey, returnedToStock, settledByOrder, settledExAds } from './settlements';

/**
 * Publicité d'un live (§6.4) :
 * - `entered` : part de la dépense saisie, au prorata du CA ;
 * - `after_last_entry` : live après la dernière saisie, dépense depuis inconnue (résultat « estimé ») ;
 * - `from_statements` : aucune saisie, publicité prélevée sur les règlements de ses commandes ;
 * - `not_entered` : aucune saisie ni prélèvement, résultat calculé sans la pub (pastille « sans la pub »).
 */
export type LiveAdsStatus = 'entered' | 'after_last_entry' | 'from_statements' | 'not_entered';

/** Résultat d'un live (docs/03 §6.4). Montants en centimes. */
export interface LiveResult {
  channel: string;
  liveDay: string;
  /** Règlements de ses commandes, hors publicité prélevée (comptée dans `adsShareCents`). */
  settledCents: number;
  /** Publicité prélevée sur les règlements de ses commandes (positive). */
  adsDeductedCents: number;
  pendingOrders: number;
  pendingEstimateCents: number | null;
  pendingFeeSource: PendingFeeSource | null;
  cogsCents: number;
  giftsCostCents: number;
  returnedGoodsCents: number;
  packagingCents: number;
  /** Publicité du live, selon `adsStatus`. */
  adsShareCents: number;
  adsStatus: LiveAdsStatus;
  resultCents: number | null;
  unavailableReason: ResultUnavailableReason | null;
  missingCostPieces: number;
  estimated: boolean;
}

export interface LiveResultInput {
  lives: readonly LiveReport[];
  ordersByKey: Parameters<typeof returnedToStock>[0];
  settlementLines: readonly SettlementLine[];
  costs: CostResolver;
  settings: ShopSettings;
}

/**
 * Règlements réels hors publicité prélevée (ou estimés, pour les commandes non réglées) de ses commandes − coût
 * d'achat − cadeaux + marchandise revenue − emballages − publicité. Commandes non réglées sans source de frais :
 * pas de résultat (« — »), comme pour le canal. Publicité inconnue : le résultat est calculé sans elle et le dit.
 */
export function liveResults(input: LiveResultInput): LiveResult[] {
  const perOrder = settledByOrder(input.settlementLines);
  const returned = returnedToStock(input.ordersByKey, input.settlementLines, input.settings);
  const adsByChannel = new Map<string, Map<string, number | null>>();
  const liveId = (l: LiveReport) => `${l.channel}\u001f${l.liveDay}`;
  for (const channel of new Set(input.lives.map((l) => l.channel))) {
    adsByChannel.set(
      channel,
      allocateAds(
        input.lives
          .filter((l) => l.channel === channel)
          .map((l) => ({
            id: liveId(l),
            day: l.liveDay,
            revenueCents: l.kpis.revenueProductsCents,
          })),
        input.settings.ads[channel] ?? [],
      ),
    );
  }

  return input.lives.map((live) => {
    const paid = live.orders.filter((o) => !o.isCancelled);
    const settledOrders = paid.filter((o) => perOrder.has(orderKey(o.channel, o.orderId)));
    const pending = paid.filter((o) => !perOrder.has(orderKey(o.channel, o.orderId)));
    let settled = 0;
    let deducted = 0;
    for (const o of settledOrders) {
      const v = perOrder.get(orderKey(o.channel, o.orderId));
      if (!v) continue;
      settled += settledExAds(v);
      deducted -= v.ads;
    }
    const estimate = pending.length
      ? estimatePending(
          pending,
          settleRatioParts(live.channel, perOrder, input.ordersByKey),
          input.settings.manualFees[live.channel],
        )
      : { cents: 0, source: null };

    let cogs = 0;
    let gifts = 0;
    let missing = 0;
    for (const o of paid) {
      for (const l of o.lines) {
        const c = input.costs.lineCost(l).unitCents;
        if (c === null) missing += l.qty;
        else if (l.isGift) gifts += c * l.qty;
        else cogs += c * l.qty;
      }
    }
    const keys = new Set(paid.map((o) => orderKey(o.channel, o.orderId)));
    let returnedGoods = 0;
    for (const r of returned) {
      if (!keys.has(orderKey(r.channel, r.orderId))) continue;
      const line = input.ordersByKey
        .get(orderKey(r.channel, r.orderId))
        ?.lines.find((l) => l.listingKey === r.listingKey);
      returnedGoods += (line ? (input.costs.lineCost(line).unitCents ?? 0) : 0) * r.qty;
    }
    const packaging = input.settings.packagingCostPerOrderCents * paid.length;
    const share = adsByChannel.get(live.channel)?.get(liveId(live)) ?? null;
    const entered = (input.settings.ads[live.channel] ?? []).length > 0;
    let adsStatus: LiveAdsStatus;
    if (share !== null) adsStatus = 'entered';
    else if (entered) adsStatus = 'after_last_entry';
    else adsStatus = deducted !== 0 ? 'from_statements' : 'not_entered';
    // Sans part saisie, la seule publicité connue du live est celle prélevée sur ses règlements.
    const ads = share ?? deducted;
    const unavailable: ResultUnavailableReason | null = estimate === null ? 'no_fee_source' : null;
    const result =
      estimate === null
        ? null
        : settled + estimate.cents - cogs - gifts + returnedGoods - packaging - ads;
    return {
      channel: live.channel,
      liveDay: live.liveDay,
      settledCents: settled,
      adsDeductedCents: deducted,
      pendingOrders: pending.length,
      pendingEstimateCents: estimate === null ? null : pending.length ? estimate.cents : 0,
      pendingFeeSource: estimate?.source ?? null,
      cogsCents: cogs,
      giftsCostCents: gifts,
      returnedGoodsCents: returnedGoods,
      packagingCents: packaging,
      adsShareCents: ads,
      adsStatus,
      resultCents: result,
      unavailableReason: unavailable,
      missingCostPieces: missing,
      estimated: pending.length > 0 || missing > 0 || adsStatus === 'after_last_entry',
    };
  });
}

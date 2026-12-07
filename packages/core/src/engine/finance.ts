import type { ChannelAdapter } from '../channels/types';
import { SETTLEMENT_FAMILIES } from '../model/schemas';
import type { AdsEntry, ShopSettings } from '../model/settings';
import type {
  ChannelId,
  Payout,
  SettlementFamily,
  SettlementLine,
  Statement,
} from '../model/schemas';
import { applyBps, mulDivRound, ratio } from '../values/rounding';
import type { CostResolver } from './costs';
import type { Order } from './orders';
import type { FeeEstimate } from './products';
import { orderKey, returnedToStock, settledByOrder, settledExAds } from './settlements';
import type { SettledAmounts } from './settlements';

export type ResultUnavailableReason = 'no_fee_source';
export type PendingFeeSource = 'observed' | 'manual_rate';
/**
 * D'où vient la dépense publicitaire (§6.4) :
 * - `entered` : saisie du vendeur (elle l'emporte toujours) ;
 * - `from_statements` : aucune saisie, somme de la publicité prélevée sur les versements (« d'après tes relevés ») ;
 * - `not_entered` : aucune saisie ni prélèvement, résultat calculé sans la pub (pastille « sans la pub »).
 */
export type AdsSource = 'entered' | 'from_statements' | 'not_entered';

/** Compte de résultat et argent d'un canal (docs/03 §6). Montants en centimes. */
export interface ChannelFinance {
  channel: ChannelId;
  ordersPaid: number;
  ordersSettled: number;
  ordersPending: number;
  /** « Payé par les clientes » : total payé des commandes payées, port compris. */
  customersPaidTotalCents: number;
  statementsTotalCents: number;
  payoutsReceivedCents: number;
  /** Relevés − versements reçus : à afficher, pas à corriger (§6.2). */
  payoutGapCents: number;
  /** Cascade des règlements par famille (§6.1, §12.2) ; la somme est `settledTotalCents`. */
  families: Record<SettlementFamily, number>;
  /** Tous les postes d'origine, cumulés, sous leur nom d'origine. */
  components: Record<string, number>;
  settledTotalCents: number;
  /**
   * Règlements des commandes annulées (§6.4) : l'état de la commande l'emporte, ils sortent du résultat.
   * Comptés dans `settledTotalCents` et la cascade, qui montrent le relevé tel quel.
   */
  cancelledOrdersSettledCents: number;
  /** Taux de commission constaté : − commission / (paiement + coupons), lignes sans remboursement. */
  commissionRate: number | null;
  /** Taux de reversement constaté (§6.3) ; `null` sans historique — jamais de taux par défaut. */
  settleRatio: number | null;
  pendingBaseCents: number;
  /** Estimation du « à recevoir », arrondie une fois sur le total ; `null` : pas de source de frais. */
  pendingEstimateCents: number | null;
  pendingFeeSource: PendingFeeSource | null;
  expectedTotalCents: number | null;
  cogsCents: number;
  returnedGoodsCents: number;
  giftsCostCents: number;
  packagingCents: number;
  adsCents: number;
  adsSource: AdsSource;
  /** Publicité prélevée sur les versements (positive), rajoutée au règlement : elle est déjà dans `adsCents`. */
  adsDeductedFromPayoutsCents: number;
  netResultCents: number | null;
  netResultPerOrderCents: number | null;
  netResultUnavailableReason: ResultUnavailableReason | null;
  /** Pièces vendues sans coût (comptées 0 €) : le résultat porte alors « estimé » et « N sans prix ». */
  missingCostPieces: number;
  missingCostGiftPieces: number;
  missingCostRevenueCents: number;
  netResultEstimated: boolean;
  /** Boutique assujettie : TVA collectée sur les ventes nettes de retours, coupons compris (§6.5). */
  vatCollectedCents: number | null;
}

export interface FinanceInput {
  orders: readonly Order[];
  ordersByKey: ReadonlyMap<string, Order>;
  settlementLines: readonly SettlementLine[];
  statements: readonly Statement[];
  payouts: readonly Payout[];
  costs: CostResolver;
  settings: ShopSettings;
  adapters: readonly ChannelAdapter[];
}

/** Dernier cumul publicitaire saisi (§6.4) : la dépense depuis le début. */
export function latestAdsCumulative(entries: readonly AdsEntry[]): number {
  let latest: AdsEntry | undefined;
  for (const e of entries) if (!latest || e.on >= latest.on) latest = e;
  return latest?.cumulativeCents ?? 0;
}

/**
 * Publicité d'un canal (§6.4) : la saisie l'emporte quand elle existe ; sinon la publicité prélevée sur les
 * versements ; sinon rien, et le résultat porte « sans la pub ». `deductedCents` est positif.
 */
export function adsSpend(
  entries: readonly AdsEntry[],
  deductedCents: number,
): { cents: number; source: AdsSource } {
  if (entries.length) return { cents: latestAdsCumulative(entries), source: 'entered' };
  if (deductedCents !== 0) return { cents: deductedCents, source: 'from_statements' };
  return { cents: 0, source: 'not_entered' };
}

export interface RatioParts {
  settledCents: number;
  baseCents: number;
}

/**
 * Taux de reversement constaté (§6.3) : règlements hors publicité prélevée / (paiement + coupons) sur les
 * commandes réglées, connues, non annulées et sans remboursement, en centimes (numérateur et dénominateur gardés
 * pour un calcul exact). La publicité ne dépend pas de la commande : elle reste sur sa ligne (§6.4).
 */
export function settleRatioParts(
  channel: ChannelId,
  perOrder: ReadonlyMap<string, SettledAmounts>,
  ordersByKey: ReadonlyMap<string, Order>,
): RatioParts | null {
  let settledCents = 0;
  let baseCents = 0;
  for (const [key, v] of perOrder) {
    const o = ordersByKey.get(key);
    if (!o || o.channel !== channel || o.isCancelled || v.customerRefund !== 0) continue;
    settledCents += settledExAds(v);
    baseCents += v.customerPayment + v.platformDiscounts;
  }
  return baseCents === 0 ? null : { settledCents, baseCents };
}

/** Estimation de la recette d'une pièce non réglée, par canal (§12.4, §12.8). */
export function feeEstimates(input: FinanceInput): Map<ChannelId, FeeEstimate> {
  const perOrder = settledByOrder(input.settlementLines);
  const out = new Map<ChannelId, FeeEstimate>();
  for (const channel of channelsOf(input)) {
    const parts = settleRatioParts(channel, perOrder, input.ordersByKey);
    const manual = input.settings.manualFees[channel];
    if (parts)
      out.set(channel, { keptRatio: parts.settledCents / parts.baseCents, source: 'observed' });
    else if (manual)
      out.set(channel, { keptRatio: 1 - manual.rateBps / 10_000, source: 'manual_rate' });
  }
  return out;
}

function channelsOf(input: FinanceInput): ChannelId[] {
  return [
    ...new Set([
      ...input.orders.map((o) => o.channel),
      ...input.settlementLines.map((l) => l.channel),
    ]),
  ].sort();
}

/** Base d'estimation d'une commande non réglée : payé + coupons + port offert par la plateforme (§6.3). */
export function pendingBase(o: Order): number {
  return o.orderAmountCents + o.platformDiscountCents + o.shippingPlatformDiscountCents;
}

/** Recette estimée exacte (non arrondie) d'un ensemble de commandes non réglées, ou `null` sans source. */
export function estimatePending(
  pending: readonly Order[],
  parts: RatioParts | null,
  manual: ShopSettings['manualFees'][string] | undefined,
): { cents: number; source: PendingFeeSource } | null {
  if (parts) {
    const base = pending.reduce((s, o) => s + pendingBase(o), 0);
    // Calcul exact puis arrondi une seule fois, sur le total (docs/03, « Arrondis »).
    return { cents: mulDivRound(base, parts.settledCents, parts.baseCents), source: 'observed' };
  }
  if (manual) {
    const paid = pending.reduce((s, o) => s + o.orderAmountCents, 0);
    const products = pending.reduce((s, o) => s + o.productsPaidCents, 0);
    return {
      cents: paid - applyBps(products, manual.rateBps),
      source: 'manual_rate',
    };
  }
  return null;
}

function channelFinance(channel: ChannelId, input: FinanceInput): ChannelFinance {
  const { settings } = input;
  const lines = input.settlementLines.filter((l) => l.channel === channel);
  const perOrder = settledByOrder(lines);
  const paid = input.orders.filter((o) => o.channel === channel && !o.isCancelled);
  const pending = paid.filter((o) => !perOrder.has(orderKey(o.channel, o.orderId)));
  const parts = settleRatioParts(channel, perOrder, input.ordersByKey);
  const estimate = estimatePending(pending, parts, settings.manualFees[channel]);

  const families = Object.fromEntries(SETTLEMENT_FAMILIES.map((f) => [f, 0])) as Record<
    SettlementFamily,
    number
  >;
  const components: Record<string, number> = {};
  let settledTotal = 0;
  let commission = 0;
  let commissionBase = 0;
  let adsDeducted = 0;
  let cancelledSettled = 0;
  for (const l of lines) {
    settledTotal += l.totalSettlementCents;
    const order =
      l.orderId === null ? undefined : input.ordersByKey.get(orderKey(channel, l.orderId));
    if (l.isOrderLine && order?.isCancelled) cancelledSettled += l.totalSettlementCents;
    adsDeducted -= l.amounts.ads;
    for (const f of SETTLEMENT_FAMILIES) families[f] += l.families[f] ?? 0;
    for (const [k, v] of Object.entries(l.components)) components[k] = (components[k] ?? 0) + v;
    const base = l.amounts.customerPayment + l.amounts.platformDiscounts;
    if (l.isOrderLine && l.amounts.customerRefund === 0 && base > 0) {
      commission += l.amounts.commission;
      commissionBase += base;
    }
  }

  let cogs = 0;
  let gifts = 0;
  let missingPieces = 0;
  let missingGiftPieces = 0;
  let missingRevenue = 0;
  for (const o of paid) {
    for (const l of o.lines) {
      const c = input.costs.lineCost(l).unitCents;
      if (c === null) {
        if (l.isGift) missingGiftPieces += l.qty;
        else missingPieces += l.qty;
        missingRevenue += l.linePaidCents;
      } else if (l.isGift) gifts += c * l.qty;
      else cogs += c * l.qty;
    }
  }
  let returnedGoods = 0;
  for (const r of returnedToStock(input.ordersByKey, lines, settings)) {
    const line = input.ordersByKey
      .get(orderKey(r.channel, r.orderId))
      ?.lines.find((l) => l.listingKey === r.listingKey);
    const c = line ? input.costs.lineCost(line).unitCents : null;
    returnedGoods += (c ?? 0) * r.qty;
  }
  const packaging = settings.packagingCostPerOrderCents * paid.length;
  const ads = adsSpend(settings.ads[channel] ?? [], adsDeducted);
  const statementsTotal = input.statements
    .filter((s) => s.channel === channel)
    .reduce((s, x) => s + x.totalCents, 0);
  // Réglé = somme des lignes de règlement (égale aux relevés quand le canal en a), hors commandes annulées.
  const settledRetained = settledTotal - cancelledSettled;
  const received = input.payouts
    .filter((p) => p.channel === channel && p.isPaid)
    .reduce((s, p) => s + p.amountCents, 0);

  // Jamais un résultat faux : commandes non réglées sans aucune source de frais → pas de résultat (§6.4).
  const unavailable: ResultUnavailableReason | null =
    pending.length > 0 && estimate === null ? 'no_fee_source' : null;
  const expected = unavailable ? null : settledRetained + (estimate?.cents ?? 0);
  // La publicité prélevée sur les versements est rajoutée au règlement : elle est comptée dans `ads` (§6.4).
  const result =
    expected === null
      ? null
      : expected + adsDeducted - cogs + returnedGoods - gifts - packaging - ads.cents;

  let vatCollected: number | null = null;
  if (settings.vat.registered) {
    const sales = paid.reduce((s, o) => s + o.productsPaidCents + o.platformDiscountCents, 0);
    const refunds = lines.reduce((s, l) => s + (l.isOrderLine ? l.amounts.grossSalesRefund : 0), 0);
    vatCollected = mulDivRound(
      sales + refunds,
      settings.vat.rateBps,
      10_000 + settings.vat.rateBps,
    );
  }

  return {
    channel,
    ordersPaid: paid.length,
    ordersSettled: paid.length - pending.length,
    ordersPending: pending.length,
    customersPaidTotalCents: paid.reduce((s, o) => s + o.orderAmountCents, 0),
    statementsTotalCents: statementsTotal,
    payoutsReceivedCents: received,
    payoutGapCents: statementsTotal - received,
    families,
    components,
    settledTotalCents: settledTotal,
    cancelledOrdersSettledCents: cancelledSettled,
    commissionRate: commissionBase === 0 ? null : -commission / commissionBase,
    settleRatio: parts ? parts.settledCents / parts.baseCents : null,
    pendingBaseCents: pending.reduce((s, o) => s + pendingBase(o), 0),
    pendingEstimateCents: estimate?.cents ?? null,
    pendingFeeSource: pending.length > 0 ? (estimate?.source ?? null) : null,
    expectedTotalCents: expected,
    cogsCents: cogs,
    returnedGoodsCents: returnedGoods,
    giftsCostCents: gifts,
    packagingCents: packaging,
    adsCents: ads.cents,
    adsSource: ads.source,
    adsDeductedFromPayoutsCents: adsDeducted,
    netResultCents: result,
    netResultPerOrderCents: result === null ? null : (ratio(result, paid.length) ?? 0),
    netResultUnavailableReason: unavailable,
    missingCostPieces: missingPieces,
    missingCostGiftPieces: missingGiftPieces,
    missingCostRevenueCents: missingRevenue,
    netResultEstimated: pending.length > 0 || missingPieces + missingGiftPieces > 0,
    vatCollectedCents: vatCollected,
  };
}

export interface FinanceReport {
  channels: ChannelFinance[];
  /** Tous canaux : `null` dès qu'un canal inclus n'a pas de résultat (§6.4). */
  all: {
    customersPaidTotalCents: number;
    statementsTotalCents: number;
    families: Record<SettlementFamily, number>;
    netResultCents: number | null;
    netResultEstimated: boolean;
    unavailableChannels: ChannelId[];
  };
}

export function financeReport(input: FinanceInput): FinanceReport {
  const channels = channelsOf(input).map((c) => channelFinance(c, input));
  const families = Object.fromEntries(
    SETTLEMENT_FAMILIES.map((f) => [f, channels.reduce((s, c) => s + c.families[f], 0)]),
  ) as Record<SettlementFamily, number>;
  const unavailable = channels.filter((c) => c.netResultCents === null).map((c) => c.channel);
  return {
    channels,
    all: {
      customersPaidTotalCents: channels.reduce((s, c) => s + c.customersPaidTotalCents, 0),
      statementsTotalCents: channels.reduce((s, c) => s + c.statementsTotalCents, 0),
      families,
      netResultCents: unavailable.length
        ? null
        : channels.reduce((s, c) => s + (c.netResultCents ?? 0), 0),
      netResultEstimated: channels.some((c) => c.netResultEstimated),
      unavailableChannels: unavailable,
    },
  };
}

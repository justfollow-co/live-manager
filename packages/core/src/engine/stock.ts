import type { Catalog, ShopSettings } from '../model/settings';
import type { SettlementLine } from '../model/schemas';
import type { CostResolver } from './costs';
import type { Order } from './orders';
import { PARAMS } from './params';
import { orderKey, returnedToStock } from './settlements';

/** Stock théorique d'une variante d'article, commun à tous les canaux (docs/03 §8, §12.5). */
export interface StockReport {
  variantId: string;
  sellerSku: string | null;
  /** Point de départ : le dernier inventaire, sinon le stock de départ. */
  startQty: number;
  startAt: Date;
  restocked: number;
  soldSince: number;
  returnedSince: number;
  theoretical: number;
  negative: boolean;
  low: boolean;
  /** Ventes moyennes par jour de live sur les 7 derniers jours ; `null` sans vente. */
  perLiveDay: number | null;
  /** Jours de live avant rupture, au rythme récent ; `null` sans vente récente. */
  liveDaysLeft: number | null;
}

export interface StockInput {
  orders: readonly Order[];
  ordersByKey: ReadonlyMap<string, Order>;
  settlementLines: readonly SettlementLine[];
  catalog: Catalog;
  costs: CostResolver;
  settings: ShopSettings;
  /** Jours de live (date locale) par canal, pour le rythme de vente. */
  liveDays: readonly { day: string; at: Date }[];
  now: Date;
}

/**
 * Stock théorique = départ (dernier inventaire, sinon stock de départ) + réassorts − pièces des commandes payées
 * depuis + pièces revenues depuis. Une commande annulée libère sa pièce ; les cadeaux consomment du stock.
 * Une fiche non rattachée ne touche à aucun stock.
 */
export function stockReports(input: StockInput): StockReport[] {
  const returned = returnedToStock(input.ordersByKey, input.settlementLines, input.settings);
  const out: StockReport[] = [];
  for (const variant of input.catalog.variants) {
    if (!variant.stockStart) continue;
    const events = [...variant.stockEvents].sort((a, b) => a.at.getTime() - b.at.getTime());
    let start = variant.stockStart;
    for (const e of events) {
      if (e.kind === 'inventory' && e.at >= start.at) start = { qty: e.qty, at: e.at };
    }
    const restocked = events
      .filter((e) => e.kind === 'restock' && e.at > start.at)
      .reduce((s, e) => s + e.qty, 0);
    const mine = (channel: string, listingKey: string) =>
      input.costs.variantOf(channel, listingKey)?.id === variant.id;
    let sold = 0;
    const recentSold: number[] = [];
    for (const o of input.orders) {
      if (o.isCancelled || o.createdAt < start.at) continue;
      for (const l of o.lines) {
        if (!mine(l.channel, l.listingKey)) continue;
        sold += l.qty;
        if (input.now.getTime() - o.createdAt.getTime() <= PARAMS.stockoutWindowMs) {
          recentSold.push(l.qty);
        }
      }
    }
    const back = returned
      .filter((r) => mine(r.channel, r.listingKey))
      .filter((r) => {
        const o = input.ordersByKey.get(orderKey(r.channel, r.orderId));
        return o !== undefined && o.createdAt >= start.at;
      })
      .reduce((s, r) => s + r.qty, 0);
    const theoretical = start.qty + restocked - sold + back;
    const recentDays = new Set(
      input.liveDays
        .filter((d) => input.now.getTime() - d.at.getTime() <= PARAMS.stockoutWindowMs)
        .map((d) => d.day),
    ).size;
    const recent = recentSold.reduce((s, q) => s + q, 0);
    const perLiveDay = recentDays === 0 || recent === 0 ? null : recent / recentDays;
    out.push({
      variantId: variant.id,
      sellerSku: variant.sellerSku,
      startQty: start.qty,
      startAt: start.at,
      restocked,
      soldSince: sold,
      returnedSince: back,
      theoretical,
      negative: theoretical < 0,
      low: theoretical >= 0 && theoretical <= input.settings.lowStockThreshold,
      perLiveDay,
      liveDaysLeft: perLiveDay === null ? null : Math.max(0, theoretical) / perLiveDay,
    });
  }
  return out;
}

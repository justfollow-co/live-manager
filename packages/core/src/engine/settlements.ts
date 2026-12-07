import type { ShopSettings } from '../model/settings';
import type { ChannelId, SettlementAmounts, SettlementLine } from '../model/schemas';
import type { Order } from './orders';

/** Montants cumulés de plusieurs lignes de règlement, et leur règlement total. */
export interface SettledAmounts extends SettlementAmounts {
  totalSettlementCents: number;
}

export function emptySettled(): SettledAmounts {
  return {
    totalSettlementCents: 0,
    customerPayment: 0,
    platformDiscounts: 0,
    customerRefund: 0,
    grossSales: 0,
    grossSalesRefund: 0,
    netSales: 0,
    shippingNet: 0,
    fees: 0,
    adjustments: 0,
    commission: 0,
    ads: 0,
  };
}

/** Règlement hors publicité prélevée : la publicité ne se compte qu'une fois, sur sa ligne (docs/03 §6.4). */
export function settledExAds(v: { totalSettlementCents: number; ads: number }): number {
  return v.totalSettlementCents - v.ads;
}

export function addSettled(into: SettledAmounts, line: SettlementLine): void {
  into.totalSettlementCents += line.totalSettlementCents;
  for (const key of Object.keys(line.amounts) as (keyof SettlementAmounts)[]) {
    into[key] += line.amounts[key];
  }
}

export function orderKey(channel: ChannelId, orderId: string): string {
  return `${channel}\u001f${orderId}`;
}

export function orderLineKey(channel: ChannelId, orderId: string, listingKey: string): string {
  return `${channel}\u001f${orderId}\u001f${listingKey}`;
}

/**
 * Fiche d'une ligne de règlement que le canal ne précise pas (docs/03 §12.1) : celle de la commande quand elle
 * n'en a qu'une. Sinon la ligne reste sans fiche : comptée pour la commande, jamais attribuée au hasard.
 */
export function resolveListingKeys(
  orders: ReadonlyMap<string, Order>,
  lines: readonly SettlementLine[],
): SettlementLine[] {
  return lines.map((l) => {
    if (!l.isOrderLine || l.orderId === null || l.listingKey !== null) return l;
    const keys = new Set(
      orders.get(orderKey(l.channel, l.orderId))?.lines.map((x) => x.listingKey),
    );
    const [only] = keys;
    return keys.size === 1 && only !== undefined ? { ...l, listingKey: only } : l;
  });
}

export function indexOrders(orders: readonly Order[]): Map<string, Order> {
  return new Map(orders.map((o) => [orderKey(o.channel, o.orderId), o]));
}

/**
 * Règlements cumulés par commande (docs/03 §6.1) : toutes les lignes de commande des relevés, tous relevés
 * confondus, que la commande soit connue ou non.
 */
export function settledByOrder(lines: readonly SettlementLine[]): Map<string, SettledAmounts> {
  const out = new Map<string, SettledAmounts>();
  for (const l of lines) {
    if (!l.isOrderLine || l.orderId === null) continue;
    const key = orderKey(l.channel, l.orderId);
    const acc = out.get(key) ?? emptySettled();
    addSettled(acc, l);
    out.set(key, acc);
  }
  return out;
}

/**
 * Règlements cumulés par ligne de commande `(canal, commande, fiche)`, tous relevés confondus, pour les seules
 * commandes connues et non annulées (docs/03 §9 : on ne juge jamais une ligne de relevé seule).
 */
export function settledByOrderLine(
  orders: ReadonlyMap<string, Order>,
  lines: readonly SettlementLine[],
): Map<string, SettledAmounts> {
  const out = new Map<string, SettledAmounts>();
  for (const l of lines) {
    if (!l.isOrderLine || l.orderId === null || l.listingKey === null) continue;
    const order = orders.get(orderKey(l.channel, l.orderId));
    if (!order || order.isCancelled) continue;
    const key = orderLineKey(l.channel, l.orderId, l.listingKey);
    const acc = out.get(key) ?? emptySettled();
    addSettled(acc, l);
    out.set(key, acc);
  }
  return out;
}

export interface ReturnedPiece {
  channel: ChannelId;
  orderId: string;
  listingKey: string;
  qty: number;
}

/**
 * LA détection des pièces revenues (docs/03 §9), seule utilisée partout : résultat, stock, taux de retour.
 * Une ligne `(canal, commande, fiche)` d'une commande non annulée est revenue si, cumulé sur tous les relevés,
 * le remboursement du sous-total annule le sous-total. Un remboursement partiel n'est pas un retour.
 * La quantité est celle de la ligne de commande.
 */
export function detectReturns(
  orders: ReadonlyMap<string, Order>,
  lines: readonly SettlementLine[],
): ReturnedPiece[] {
  const out: ReturnedPiece[] = [];
  for (const [key, v] of settledByOrderLine(orders, lines)) {
    if (!(v.grossSalesRefund < 0 && v.grossSalesRefund + v.grossSales === 0)) continue;
    const [channel = '', orderId = '', listingKey = ''] = key.split('\u001f');
    const order = orders.get(orderKey(channel, orderId));
    const qty = (order?.lines ?? [])
      .filter((l) => l.listingKey === listingKey)
      .reduce((s, l) => s + l.qty, 0);
    out.push({ channel, orderId, listingKey, qty });
  }
  return out.sort((a, b) =>
    `${a.channel}|${a.orderId}|${a.listingKey}`.localeCompare(
      `${b.channel}|${b.orderId}|${b.listingKey}`,
    ),
  );
}

/**
 * Pièces qui reviennent en stock : les retours détectés, si « les retours reviennent en stock » est actif.
 * La même liste sert au stock (§8) et à la marchandise revenue du résultat (§6.4).
 */
export function returnedToStock(
  orders: ReadonlyMap<string, Order>,
  lines: readonly SettlementLine[],
  settings: Pick<ShopSettings, 'returnsBackToStock'>,
): ReturnedPiece[] {
  return settings.returnsBackToStock ? detectReturns(orders, lines) : [];
}

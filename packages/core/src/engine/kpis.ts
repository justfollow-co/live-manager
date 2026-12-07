import type { OrderSource } from '../model/schemas';
import { formatInTimeZone } from '../values/dates';
import { ratio } from '../values/rounding';
import type { Order } from './orders';
import { orderKey } from './settlements';

/** Indicateurs d'un ensemble de commandes (docs/03 §4). Montants en centimes ; moyennes non arrondies. */
export interface Kpis {
  ordersPaid: number;
  ordersCancelled: number;
  ordersNeverPaid: number;
  /** Annulées / toutes ; `null` sans commande. */
  cancelRate: number | null;
  /** Acheteuses distinctes au pseudo connu. */
  buyers: number;
  /**
   * Commandes payées sans pseudo : on ne sait pas qui a acheté, ni si c'est la même personne. Ni nouvelles ni
   * fidèles, elles sont comptées à part (« inconnues »).
   */
  buyersUnknown: number;
  /** Acheteuses au pseudo connu dont c'est la toute première commande payée connue (si l'historique est fourni). */
  newBuyers: number | null;
  pieces: number;
  gifts: number;
  /** Ce que les clientes ont payé pour les articles. */
  revenueProductsCents: number;
  /** Total payé, port compris. */
  revenueTotalPaidCents: number;
  shippingPaidCents: number;
  platformDiscountsCents: number;
  avgBasketCents: number | null;
  piecesPerOrder: number | null;
  ordersMultiPiece: number;
  multiPieceShare: number | null;
  topProduct: { title: string; revenueCents: number; share: number | null } | null;
  bySource: Partial<Record<OrderSource, number>>;
  byPaymentMethod: Record<string, number>;
  byRegion: Record<string, number>;
  /** Pièces par couleur et par taille (variation coupée sur la première virgule, docs/03 §5). */
  byColor: Record<string, number>;
  bySize: Record<string, number>;
  /** CA produits par tranche de demi-heure (heure locale de la boutique), dans l'ordre. */
  byHalfHour: { slot: string; orders: number; revenueCents: number }[];
  durationMs: number | null;
  revenuePerHourCents: number | null;
}

export interface KpiOptions {
  timeZone: string;
  /** Durée cumulée des sessions, pour le CA par heure. */
  durationMs?: number;
  /** Première commande payée connue de chaque acheteuse (`buyerKey` → clé de commande). */
  firstOrderOfBuyer?: ReadonlyMap<string, string>;
}

/** Découpe une variation en couleur et taille : sur la première `, ` ; à défaut, tout va dans la couleur. */
export function splitVariation(variation: string | null): { color: string; size: string | null } {
  if (variation === null) return { color: '', size: null };
  const i = variation.indexOf(', ');
  return i < 0
    ? { color: variation, size: null }
    : { color: variation.slice(0, i), size: variation.slice(i + 2) };
}

/**
 * Une acheteuse est comptée par canal : un pseudo de deux canaux ne se rapproche pas (docs/03 §12.2).
 * `null` : pas de pseudo, acheteuse inconnue.
 */
function buyerId(o: Order): string | null {
  return o.buyerKey ? `${o.channel}\u001f${o.buyerKey}` : null;
}

function bump(rec: Record<string, number>, key: string, by = 1): void {
  rec[key] = (rec[key] ?? 0) + by;
}

export function computeKpis(orders: readonly Order[], options: KpiOptions): Kpis {
  const paid = orders.filter((o) => !o.isCancelled);
  const cancelled = orders.filter((o) => o.isCancelled);
  const sum = (f: (o: Order) => number) => paid.reduce((s, o) => s + f(o), 0);
  const revenue = sum((o) => o.productsPaidCents);
  const pieces = sum((o) => o.pieces);

  const byTitle = new Map<string, number>();
  const byColor: Record<string, number> = {};
  const bySize: Record<string, number> = {};
  const bySource: Partial<Record<OrderSource, number>> = {};
  const byPaymentMethod: Record<string, number> = {};
  const byRegion: Record<string, number> = {};
  const halfHours = new Map<string, { orders: number; revenueCents: number }>();
  for (const o of paid) {
    bySource[o.orderSource] = (bySource[o.orderSource] ?? 0) + 1;
    bump(byPaymentMethod, o.paymentMethod ?? '');
    bump(byRegion, o.region ?? '');
    const local = formatInTimeZone(o.createdAt, options.timeZone); // YYYY-MM-DD HH:mm:ss
    const minutes = Number(local.slice(14, 16)) < 30 ? '00' : '30';
    const slot = `${local.slice(0, 13)}:${minutes}`;
    const h = halfHours.get(slot) ?? { orders: 0, revenueCents: 0 };
    h.orders += 1;
    h.revenueCents += o.productsPaidCents;
    halfHours.set(slot, h);
    for (const l of o.lines) {
      if (l.isGift) continue;
      byTitle.set(l.title, (byTitle.get(l.title) ?? 0) + l.linePaidCents);
      const { color, size } = splitVariation(l.variation);
      bump(byColor, color, l.qty);
      if (size !== null) bump(bySize, size, l.qty);
    }
  }
  let top: [string, number] | null = null;
  for (const entry of byTitle) if (top === null || entry[1] > top[1]) top = entry;

  let newBuyers: number | null = null;
  if (options.firstOrderOfBuyer) {
    const first = options.firstOrderOfBuyer;
    const fresh = new Set<string>();
    for (const o of paid) {
      const buyer = buyerId(o);
      if (buyer !== null && first.get(buyer) === orderKey(o.channel, o.orderId)) fresh.add(buyer);
    }
    newBuyers = fresh.size;
  }

  const durationMs = options.durationMs ?? null;
  const multi = paid.filter((o) => o.pieces >= 2).length;
  return {
    ordersPaid: paid.length,
    ordersCancelled: cancelled.length,
    ordersNeverPaid: cancelled.filter((o) => o.neverPaid).length,
    cancelRate: ratio(cancelled.length, orders.length),
    buyers: new Set(paid.flatMap((o) => buyerId(o) ?? [])).size,
    buyersUnknown: paid.filter((o) => buyerId(o) === null).length,
    newBuyers,
    pieces,
    gifts: sum((o) => o.gifts),
    revenueProductsCents: revenue,
    revenueTotalPaidCents: sum((o) => o.orderAmountCents),
    shippingPaidCents: sum((o) => o.shippingPaidCents),
    platformDiscountsCents: sum((o) => o.platformDiscountCents),
    avgBasketCents: ratio(revenue, paid.length),
    piecesPerOrder: ratio(pieces, paid.length),
    ordersMultiPiece: multi,
    multiPieceShare: ratio(multi, paid.length),
    topProduct: top && { title: top[0], revenueCents: top[1], share: ratio(top[1], revenue) },
    bySource,
    byPaymentMethod,
    byRegion,
    byColor,
    bySize,
    byHalfHour: [...halfHours]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([slot, v]) => ({ slot, ...v })),
    durationMs,
    revenuePerHourCents:
      durationMs === null || durationMs <= 0 ? null : (revenue * 3_600_000) / durationMs,
  };
}

/** Première commande payée connue de chaque acheteuse, par ordre chronologique (nouvelles acheteuses, §4). */
export function firstOrderOfBuyer(orders: readonly Order[]): Map<string, string> {
  const paid = orders
    .filter((o) => !o.isCancelled)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const first = new Map<string, string>();
  for (const o of paid) {
    const buyer = buyerId(o);
    if (buyer !== null && !first.has(buyer)) first.set(buyer, orderKey(o.channel, o.orderId));
  }
  return first;
}

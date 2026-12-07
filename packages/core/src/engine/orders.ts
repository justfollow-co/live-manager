import type { ChannelId, OrderLine, OrderSource } from '../model/schemas';

/** Une commande, vue agrégée de ses lignes (docs/03 §2). */
export interface Order {
  channel: ChannelId;
  orderId: string;
  /** Plus petite date de création des lignes. */
  createdAt: Date;
  isCancelled: boolean;
  neverPaid: boolean;
  /** Somme de ce que la cliente a payé pour les articles. */
  productsPaidCents: number;
  /** Somme des coupons de la plateforme (reversés au vendeur). */
  platformDiscountCents: number;
  /** Port payé par la cliente (niveau commande, pris une fois). */
  shippingPaidCents: number;
  shippingPlatformDiscountCents: number;
  /** Total payé par la cliente, port compris (niveau commande, pris une fois). */
  orderAmountCents: number;
  /** Quantités hors cadeaux. */
  pieces: number;
  /** Quantités des lignes cadeaux. */
  gifts: number;
  orderSource: OrderSource;
  orderSourceRaw: string | null;
  buyerKey: string | null;
  country: string | null;
  countryCode: string | null;
  region: string | null;
  paymentMethod: string | null;
  lines: OrderLine[];
}

/**
 * Regroupe les lignes par commande `(canal, commande)`. Les champs de niveau commande, répétés sur chaque ligne,
 * sont pris une seule fois. L'ordre des commandes est celui de leur première ligne.
 */
export function buildOrders(lines: readonly OrderLine[]): Order[] {
  const groups = new Map<string, OrderLine[]>();
  for (const l of lines) {
    const key = `${l.channel}\u001f${l.orderId}`;
    const group = groups.get(key);
    if (group) group.push(l);
    else groups.set(key, [l]);
  }
  const orders: Order[] = [];
  for (const ls of groups.values()) {
    const [first, ...rest] = ls;
    if (!first) continue;
    let createdAt = first.createdAt;
    for (const l of rest) if (l.createdAt < createdAt) createdAt = l.createdAt;
    const sum = (f: (l: OrderLine) => number) => ls.reduce((s, l) => s + f(l), 0);
    const max = (f: (l: OrderLine) => number) => Math.max(...ls.map(f));
    orders.push({
      channel: first.channel,
      orderId: first.orderId,
      createdAt,
      isCancelled: ls.some((l) => l.isCancelled),
      neverPaid: ls.some((l) => l.neverPaid),
      productsPaidCents: sum((l) => l.linePaidCents),
      platformDiscountCents: sum((l) => l.platformDiscountCents),
      shippingPaidCents: max((l) => l.shippingPaidCents),
      shippingPlatformDiscountCents: max((l) => l.shippingPlatformDiscountCents),
      orderAmountCents: first.orderAmountCents,
      pieces: sum((l) => (l.isGift ? 0 : l.qty)),
      gifts: sum((l) => (l.isGift ? l.qty : 0)),
      orderSource: first.orderSource,
      orderSourceRaw: first.orderSourceRaw,
      buyerKey: first.buyerKey,
      country: first.country,
      countryCode: first.countryCode,
      region: first.region,
      paymentMethod: first.paymentMethod,
      lines: ls,
    });
  }
  return orders;
}

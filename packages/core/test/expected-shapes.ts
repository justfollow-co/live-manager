import type { Kpis } from '../src/engine/kpis';
import type { OrderSource } from '../src/model/schemas';

/** Arrondi à deux décimales comme l'oracle (`round(x + 1e-9, 2)`). */
export const r2 = (x: number) => Math.round((x + 1e-9) * 100) / 100;
export const eur = (cents: number) => r2(cents / 100);
export const eurOrNull = (cents: number | null) => (cents === null ? null : eur(cents));

/** Libellés d'origine des commandes dans les fichiers attendus (export TikTok Shop, docs/02 §1.2). */
const SOURCE_LABEL: Record<OrderSource, string> = {
  live: 'LIVE',
  listing: 'Product cards',
  video: 'Videos',
  other: 'other',
  unknown: 'unknown',
};

/** Indicateurs du moteur, mis dans la forme des fichiers attendus (euros, deux décimales). */
export function kpisAsExpected(k: Kpis, keys: string[]): Record<string, unknown> {
  const all: Record<string, unknown> = {
    orders_paid: k.ordersPaid,
    orders_cancelled: k.ordersCancelled,
    orders_never_paid: k.ordersNeverPaid,
    cancel_rate: r2(k.cancelRate ?? 0),
    buyers: k.buyers,
    buyers_unknown: k.buyersUnknown,
    new_buyers: k.newBuyers,
    pieces: k.pieces,
    gifts: k.gifts,
    revenue_products: eur(k.revenueProductsCents),
    revenue_total_paid: eur(k.revenueTotalPaidCents),
    shipping_paid: eur(k.shippingPaidCents),
    platform_discounts: eur(k.platformDiscountsCents),
    avg_basket: eur(k.avgBasketCents ?? 0),
    pieces_per_order: r2(k.piecesPerOrder ?? 0),
    orders_multi_piece: k.ordersMultiPiece,
    top_product: k.topProduct?.title ?? null,
    top_product_share: r2(k.topProduct?.share ?? 0),
    by_channel: Object.fromEntries(
      Object.entries(k.bySource).map(([s, n]) => [SOURCE_LABEL[s as OrderSource], n]),
    ),
    by_payment_method: k.byPaymentMethod,
    duration_hours: k.durationMs === null ? null : r2(k.durationMs / 3_600_000),
    revenue_per_hour: k.revenuePerHourCents === null ? 0 : eur(k.revenuePerHourCents),
  };
  return Object.fromEntries(keys.map((key) => [key, all[key]]));
}

import { describe, expect, it } from 'vitest';
import type { ProductReport } from '../src/engine/products';
import { eur, eurOrNull, r2 } from './expected-shapes';
import { fixtureEngine } from './engine-fixture';
import { expected } from './helpers';

const want = expected<Record<string, unknown>[]>('products.json');
const rate = (x: number | null) => (x === null ? null : r2(x));
const perPiece = (x: number | null) => (x === null ? null : eur(x));

function asExpected(p: ProductReport): Record<string, unknown> {
  return {
    sku_id: p.listingKeys[0],
    seller_sku: p.sellerSku ?? '',
    product_name: p.title,
    variation: p.variation ?? '',
    is_gift: p.isGift,
    pieces: p.pieces,
    revenue_paid: eur(p.revenuePaidCents),
    platform_discounts: eur(p.platformDiscountsCents),
    orders: p.orders,
    revenue_seller: eur(p.revenueSellerCents),
    unit_cost: eurOrNull(p.unitCostCents),
    cost_total: eurOrNull(p.costTotalCents),
    gross_margin: eurOrNull(p.grossMarginCents),
    gross_margin_rate: rate(p.grossMarginRate),
    refunded_amount: eur(p.refundedCents),
    returned_pieces: p.returnedPieces,
    return_rate: rate(p.returnRate),
    resale_price: perPiece(p.resalePriceCents),
    pieces_settled: p.piecesSettled,
    margin_price: perPiece(p.marginPriceCents),
    net_per_piece: perPiece(p.netPerPieceCents),
    net_per_piece_estimated: p.netPerPieceEstimated,
    net_sales_per_piece: perPiece(p.netSalesPerPieceCents),
    fees_per_piece: perPiece(p.feesPerPieceCents),
    shipping_net_per_piece: perPiece(p.shippingNetPerPieceCents),
    adjustments_per_piece: perPiece(p.adjustmentsPerPieceCents),
    margin_per_piece: perPiece(p.marginPerPieceCents),
    margin_rate: rate(p.marginRate),
  };
}

describe('fixtures/expected/products.json', () => {
  it('un rapport par fiche, dans l’ordre attendu', async () => {
    const got = (await fixtureEngine()).products().map(asExpected);
    expect(got.map((p) => p.sku_id)).toEqual(want.map((p) => p.sku_id));
    got.forEach((p, i) => expect(p, String(p.sku_id)).toEqual(want[i]));
  });

  it('le taux de marge se rapporte au prix de la base (docs/03 §12.4)', async () => {
    const p = (await fixtureEngine()).products().find((x) => x.sellerSku === 'Pull_LEOPARD_BEIGE');
    expect(perPiece(p?.resalePriceCents ?? null)).toBe(22.75);
    expect(perPiece(p?.marginPriceCents ?? null)).toBe(22.71);
    // l'info-bulle tombe juste : ventes + frais + port net + ajustements = recette nette
    const sum =
      (p?.netSalesPerPieceCents ?? 0) +
      (p?.feesPerPieceCents ?? 0) +
      (p?.shippingNetPerPieceCents ?? 0) +
      (p?.adjustmentsPerPieceCents ?? 0);
    expect(sum).toBeCloseTo(p?.netPerPieceCents ?? NaN, 6);
  });
});

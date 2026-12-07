import { describe, expect, it } from 'vitest';
import type { ChannelFinance } from '../src/engine/finance';
import { SETTLEMENT_FAMILIES } from '../src/model/schemas';
import { eur, eurOrNull, r2 } from './expected-shapes';
import { fixtureEngine } from './engine-fixture';
import { expected } from './helpers';

const want = expected<Record<string, unknown>>('finance.json');

/** Détail des postes TikTok Shop de finance.json, à partir des postes d'origine cumulés. */
function breakdown(c: Record<string, number>) {
  const v = (k: string) => c[k] ?? 0;
  return {
    customer_payment: eur(v('Customer payment')),
    platform_discounts: eur(v('Platform discounts')),
    platform_discounts_refund: eur(v('Platform discounts refund')),
    customer_refund: eur(v('Customer refund')),
    commission: eur(v('TikTok Shop commission fee')),
    shipping_label: eur(v('TikTok Shop shipping fee')),
    shipping_incentive: eur(v('TikTok Shop shipping incentive')),
    epr: eur(v('EPR Pay on Behalf service fee')),
    smart_promotion: eur(v('Smart Promotion fee')),
    return_shipping_net: eur(
      v('Actual return shipping fee') + v('Return shipping fee reimbursement'),
    ),
    adjustments: eur(v('Adjustment amount')),
    total_settlement: eur(v('Total settlement amount')),
  };
}

function asExpected(f: ChannelFinance): Record<string, unknown> {
  return {
    orders_paid: f.ordersPaid,
    orders_settled: f.ordersSettled,
    orders_pending: f.ordersPending,
    customers_paid_total: eur(f.customersPaidTotalCents),
    statements_total: eur(f.statementsTotalCents),
    payments_received: eur(f.payoutsReceivedCents),
    cancelled_orders_settled: eur(f.cancelledOrdersSettledCents),
    settled_breakdown: breakdown(f.components),
    observed_commission_rate_pct: f.commissionRate === null ? null : r2(f.commissionRate * 100),
    settle_ratio: f.settleRatio === null ? null : Math.round(f.settleRatio * 10_000) / 10_000,
    pending_base: eur(f.pendingBaseCents),
    pending_estimate: eurOrNull(f.pendingEstimateCents),
    tiktok_total_expected: eurOrNull(f.expectedTotalCents),
    cogs: eur(f.cogsCents),
    returned_goods_cost: eur(f.returnedGoodsCents),
    gifts_cost: eur(f.giftsCostCents),
    packaging: eur(f.packagingCents),
    ads: eur(f.adsCents),
    ads_source: f.adsSource,
    ads_deducted_from_payouts: eur(f.adsDeductedFromPayoutsCents),
    net_result: eurOrNull(f.netResultCents),
    net_result_per_order: eurOrNull(f.netResultPerOrderCents),
    net_result_unavailable_reason: f.netResultUnavailableReason,
    pending_fee_source: f.pendingFeeSource,
    missing_cost_pieces: f.missingCostPieces,
    missing_cost_gift_pieces: f.missingCostGiftPieces,
    missing_cost_revenue: eur(f.missingCostRevenueCents),
    net_result_estimated: f.netResultEstimated,
  };
}

describe('fixtures/expected/finance.json', () => {
  it('compte de résultat du canal', async () => {
    const report = (await fixtureEngine()).finance();
    expect(report.channels).toHaveLength(1);
    const [tiktok] = report.channels;
    if (!tiktok) throw new Error('canal absent');
    expect(asExpected(tiktok)).toEqual(want);
    expect(report.all.netResultCents).toBe(tiktok.netResultCents);
  });

  it('familles de la cascade : la somme égale le règlement, un poste inconnu va dans « autres »', async () => {
    const { merged, finance } = await fixtureEngine();
    for (const l of merged.settlementLines) {
      const sum = SETTLEMENT_FAMILIES.reduce((s, f) => s + (l.families[f] ?? 0), 0);
      expect(sum, l.lineKey).toBe(l.totalSettlementCents);
    }
    const [f] = finance().channels;
    const c = f?.components ?? {};
    expect(f?.families).toEqual({
      payment: c['Customer payment'],
      platform_support: (c['Platform discounts'] ?? 0) + (c['Platform discounts refund'] ?? 0),
      refunds: c['Customer refund'],
      commission: c['TikTok Shop commission fee'],
      payment_fees: 0,
      shipping:
        (c['TikTok Shop shipping fee'] ?? 0) +
        (c['TikTok Shop shipping incentive'] ?? 0) +
        (c['Actual return shipping fee'] ?? 0) +
        (c['Return shipping fee reimbursement'] ?? 0),
      fee_taxes: 0,
      ads: c['GMV Max ad fee'] ?? 0,
      // aucun poste inexpliqué sur le jeu de test : « autres » = éco-participation + Smart Promotion
      other: (c['EPR Pay on Behalf service fee'] ?? 0) + (c['Smart Promotion fee'] ?? 0),
    });
  });
});

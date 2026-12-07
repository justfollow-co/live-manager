import { describe, expect, it } from 'vitest';
import { readResponses } from '../src/channels/whatnot/api-map';
import { whatnotAdapter } from '../src/channels/whatnot';
import { analyze } from '../src/engine/analyze';
import { importApiResponses, importFile } from '../src/engine/import';
import { mergeImports } from '../src/engine/merge';
import { SETTLEMENT_FAMILIES } from '../src/model/schemas';
import type { ChannelImport } from '../src/model/schemas';
import { eur, eurOrNull } from './expected-shapes';
import { catalogWith, settingsWith } from './factory';
import { ctx, expected } from './helpers';
import { recordedResponses, reportCsv } from './whatnot-replay';

interface ExpectedSession {
  show_id: string;
  starts_at: string;
  ends_at: string | null;
  orders_paid: number;
  orders_cancelled: number;
  gifts: number;
  revenue_products: number;
  buyers: number;
  new_buyers: number | null;
  buyers_unknown: number;
  platform_estimate: number | null;
}

interface ExpectedWhatnot {
  orders: number;
  orders_paid: number;
  orders_cancelled: number;
  orders_never_paid: number;
  gift_orders: number;
  revenue_products: number;
  customers_paid_total: number;
  settlement_lines: number;
  settled_total: number;
  cancelled_orders_settled: number;
  families: Record<string, number>;
  orders_settled: number;
  orders_pending: number;
  settle_ratio: number | null;
  pending_base: number;
  pending_estimate: number | null;
  expected_total: number | null;
  sessions: ExpectedSession[];
}

const want = expected<ExpectedWhatnot>('whatnot.json');
const settings = settingsWith({ timeZone: ctx.timeZone });

async function apiImport(): Promise<ChannelImport> {
  return importApiResponses(whatnotAdapter, recordedResponses(), ctx);
}

describe('Whatnot : réponses enregistrées (fixtures/whatnot/api)', () => {
  it('chaque réponse respecte le schéma généré depuis l’OpenAPI', () => {
    const data = readResponses(recordedResponses());
    expect(data.orders.size).toBe(200);
    expect([...data.items.values()].flat()).toHaveLength(200);
    expect(data.analytics.size).toBe(15);
    expect(data.reportTexts).toHaveLength(1);
  });

  it('donne les résultats attendus de l’oracle (fixtures/expected/whatnot.json)', async () => {
    const merged = mergeImports([await apiImport()]);
    const a = analyze(merged, settings, catalogWith());
    const all = a.lives.all;
    const f = a.finance.channels.find((c) => c.channel === 'whatnot');
    if (!f) throw new Error('canal absent');

    expect({
      orders: a.orders.length,
      orders_paid: all.ordersPaid,
      orders_cancelled: all.ordersCancelled,
      orders_never_paid: all.ordersNeverPaid,
      gift_orders: a.orders.filter((o) => !o.isCancelled && o.gifts > 0).length,
      revenue_products: eur(all.revenueProductsCents),
      customers_paid_total: eur(f.customersPaidTotalCents),
      settlement_lines: merged.settlementLines.length,
      settled_total: eur(f.settledTotalCents),
      cancelled_orders_settled: eur(f.cancelledOrdersSettledCents),
      families: Object.fromEntries(
        Object.keys(want.families).map((k) => [k, eur(f.families[k as keyof typeof f.families])]),
      ),
      orders_settled: f.ordersSettled,
      orders_pending: f.ordersPending,
      settle_ratio: f.settleRatio === null ? null : Math.round(f.settleRatio * 10_000) / 10_000,
      pending_base: eur(f.pendingBaseCents),
      pending_estimate: eurOrNull(f.pendingEstimateCents),
      expected_total: eurOrNull(f.expectedTotalCents),
    }).toEqual({ ...want, sessions: undefined, families: want.families } as unknown);

    const sessions = a.lives.lives
      .flatMap((l) => l.sessions)
      .map(({ session: s, kpis: k }) => ({
        show_id: s.id.replace(/^whatnot:/, ''),
        starts_at: s.start.toISOString(),
        ends_at: s.end.toISOString(),
        orders_paid: k.ordersPaid,
        orders_cancelled: k.ordersCancelled,
        gifts: k.gifts,
        revenue_products: eur(k.revenueProductsCents),
        buyers: k.buyers,
        new_buyers: k.newBuyers,
        buyers_unknown: k.buyersUnknown,
        platform_estimate: eurOrNull(s.stats?.platformEstimateCents ?? null),
      }))
      .sort((x, y) => x.show_id.localeCompare(y.show_id));
    expect(sessions).toEqual(
      want.sessions.map((s) => ({ ...s, ends_at: s.ends_at ?? s.starts_at })),
    );
  });

  it('le réglé d’un live recoupe l’estimation de Whatnot (lives dont tout est réglé)', async () => {
    const imp = await apiImport();
    const a = analyze(mergeImports([imp]), settings, catalogWith());
    const from = imp.meta.coversFrom ?? new Date(0);
    // Lives entièrement dans l'échantillon (200 commandes, rapport du 30/11 au 07/12) et entièrement réglés.
    const checked = a.lives.lives.flatMap((live, i) => {
      const s = live.sessions[0]?.session;
      const r = a.liveResults[i];
      const estimate = s?.stats?.platformEstimateCents ?? null;
      return live.sessions.length === 1 &&
        s &&
        s.start >= from &&
        r?.pendingOrders === 0 &&
        live.kpis.ordersPaid > 0 &&
        estimate !== null
        ? [{ live: live.liveDay, settled: r.settledCents, estimate }]
        : [];
    });
    expect(checked.map((c) => c.live)).toEqual(['2026-12-02', '2026-12-04']);
    for (const c of checked) expect(c.settled).toBe(c.estimate);
  });

  it('la somme des familles égale le règlement, ligne par ligne', async () => {
    const imp = await apiImport();
    for (const l of imp.settlementLines) {
      const sum = SETTLEMENT_FAMILIES.reduce((s, k) => s + l.families[k], 0);
      expect(sum).toBe(l.totalSettlementCents);
    }
  });

  it('ne garde ni pseudo, ni identifiant d’acheteuse, ni message de transaction', async () => {
    const text = JSON.stringify(await apiImport());
    expect(text).not.toMatch(/buyer_\d|acheteuse|anonymise|Received a tip|\[pseudo\]/);
    expect((await apiImport()).orderLines.every((l) => l.buyerKey === null)).toBe(true);
  });

  it('rejouer la même synchronisation ne change rien (même empreinte)', async () => {
    const one = await apiImport();
    const merged = mergeImports([one, await apiImport()]);
    expect(merged.duplicates).toHaveLength(1);
  });
});

describe('Whatnot : rapport financier en fichier (secours)', () => {
  const bytes = new TextEncoder().encode(reportCsv);

  it('est reconnu sans rien demander et lu comme l’API', async () => {
    const file = await importFile('seller_financial_report.csv', bytes, ctx);
    expect(file.meta.fileKind).toBe('whatnot.financial_report');
    expect(file.settlementLines).toEqual((await apiImport()).settlementLines);
  });

  it('une transaction présente dans l’API et dans le fichier n’est comptée qu’une fois', async () => {
    const file = await importFile('seller_financial_report.csv', bytes, ctx);
    const merged = mergeImports([await apiImport(), file]);
    expect(merged.settlementLines).toHaveLength(want.settlement_lines);
    const f = analyze(merged, settings, catalogWith()).finance.channels[0];
    expect(eur(f?.settledTotalCents ?? 0)).toBe(want.settled_total);
  });
});

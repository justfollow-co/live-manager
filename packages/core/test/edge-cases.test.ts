import { describe, expect, it } from 'vitest';
import { buildOrders } from '../src/engine/orders';
import { computeKpis } from '../src/engine/kpis';
import { kpisAsExpected } from './expected-shapes';
import { expected, importFixture, shopSettings } from './helpers';

interface ExpectedEdge {
  rows: number;
  orders: number;
  partial: boolean;
  countries: Record<string, number>;
  regions: Record<string, number>;
  gift_lines: number;
  kpis: Record<string, unknown>;
}

const want = expected<Record<string, ExpectedEdge>>('edge_cases.json');

function countBy(values: (string | null)[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) out[v ?? ''] = (out[v ?? ''] ?? 0) + 1;
  return out;
}

describe('fixtures/expected/edge_cases.json', () => {
  it.each(Object.keys(want))('%s', async (name) => {
    const imp = await importFixture(`edge/${name}`);
    const orders = buildOrders(imp.orderLines);
    const w = want[name];
    expect({
      rows: imp.meta.rows,
      orders: imp.meta.orders,
      partial: imp.meta.isPartial,
      countries: countBy(orders.map((o) => o.country)),
      regions: countBy(orders.map((o) => o.region)),
      gift_lines: imp.orderLines.filter((l) => l.isGift).length,
    }).toEqual({
      rows: w?.rows,
      orders: w?.orders,
      partial: w?.partial,
      countries: w?.countries,
      regions: w?.regions,
      gift_lines: w?.gift_lines,
    });
  });

  it.each(Object.keys(want))('%s : indicateurs (docs/03 §4)', async (name) => {
    const imp = await importFixture(`edge/${name}`);
    const kpis = computeKpis(buildOrders(imp.orderLines), { timeZone: shopSettings.timeZone });
    const w = want[name]?.kpis ?? {};
    expect(kpisAsExpected(kpis, Object.keys(w))).toEqual(w);
  });

  it('variante d’en-tête géographique : pays dans `State`, région dans `Country`', async () => {
    const imp = await importFixture('edge/orders_alt_geo_header.csv');
    const be = imp.orderLines.find((l) => l.country === 'Belgium');
    expect(be?.countryCode).toBe('BE');
    expect(be?.region).toBe('Brussels-Capital Region');
  });

  it('les cadeaux ne comptent pas dans les pièces', async () => {
    const imp = await importFixture('edge/orders_with_gifts.csv');
    const orders = buildOrders(imp.orderLines);
    const giftLines = imp.orderLines.filter((l) => l.isGift);
    expect(giftLines.length).toBeGreaterThan(0);
    expect(orders.reduce((s, o) => s + o.gifts, 0)).toBe(giftLines.reduce((s, l) => s + l.qty, 0));
  });
});

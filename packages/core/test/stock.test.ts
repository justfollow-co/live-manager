import { describe, expect, it } from 'vitest';
import { stockReports } from '../src/engine/stock';
import { formatInTimeZone } from '../src/values/dates';
import { fixtureEngine } from './engine-fixture';
import { catalog, expected, shopSettings } from './helpers';

const want = expected<Record<string, unknown>[]>('stock.json');

describe('fixtures/expected/stock.json', () => {
  it('stock théorique par variante', async () => {
    const { input } = await fixtureEngine();
    const got = stockReports({
      ...input,
      catalog,
      liveDays: [],
      now: new Date('2026-11-23T12:00:00Z'),
    });
    expect(
      got.map((s) => ({
        sku_id: s.variantId.replace(/^v_/, ''),
        seller_sku: s.sellerSku,
        stock_initial: s.startQty,
        stock_date: formatInTimeZone(s.startAt, shopSettings.timeZone).replace(' ', 'T'),
        sold_since: s.soldSince,
        returned_since: s.returnedSince,
        stock_theoretical: s.theoretical,
      })),
    ).toEqual(want);
  });
});

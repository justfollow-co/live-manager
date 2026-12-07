import { describe, expect, it } from 'vitest';
import { mergeImports } from '../src/engine/merge';
import { buildOrders } from '../src/engine/orders';
import { formatInTimeZone } from '../src/values/dates';
import { ctx, expected, importAllFixtures, importFixture, settings } from './helpers';

interface ExpectedImports {
  order_files: {
    rows: number;
    orders: number;
    from: string;
    to: string;
    partial: boolean;
    has_cancellations: boolean;
    file: string;
  }[];
  order_lines_after_merge: number;
  orders_after_merge: number;
  orders_cancelled: number;
  income_detail_lines_after_merge: number;
  statements: number;
  payments: number;
  detected_variants: number;
  variants_missing_in_catalog: string[];
}

const want = expected<ExpectedImports>('imports.json');

describe('fixtures/expected/imports.json', () => {
  it('métadonnées de chaque export de commandes', async () => {
    const got = await Promise.all(settings._fixture_files.orders.map((f) => importFixture(f)));
    expect(
      got.map(({ meta }) => ({
        rows: meta.rows,
        orders: meta.orders,
        from: meta.coversFrom && formatInTimeZone(meta.coversFrom, ctx.timeZone),
        to: meta.coversTo && formatInTimeZone(meta.coversTo, ctx.timeZone),
        partial: meta.isPartial,
        has_cancellations: meta.hasCancellations,
        file: meta.fileName,
      })),
    ).toEqual(want.order_files);
  });

  it('fusion des quatre fichiers', async () => {
    const merged = mergeImports(await importAllFixtures());
    const orders = buildOrders(merged.orderLines);
    const variants = new Set(merged.orderLines.map((l) => l.listingKey));
    const catalog = new Set(settings.catalog.map((c) => c.sku_id));

    expect({
      order_lines_after_merge: merged.orderLines.length,
      orders_after_merge: orders.length,
      orders_cancelled: orders.filter((o) => o.isCancelled).length,
      income_detail_lines_after_merge: merged.settlementLines.length,
      statements: merged.statements.length,
      payments: merged.payouts.length,
      detected_variants: variants.size,
      variants_missing_in_catalog: [...variants].filter((v) => !catalog.has(v)).sort(),
    }).toEqual({
      order_lines_after_merge: want.order_lines_after_merge,
      orders_after_merge: want.orders_after_merge,
      orders_cancelled: want.orders_cancelled,
      income_detail_lines_after_merge: want.income_detail_lines_after_merge,
      statements: want.statements,
      payments: want.payments,
      detected_variants: want.detected_variants,
      variants_missing_in_catalog: want.variants_missing_in_catalog,
    });
  });

  it('montants en centimes entiers, identifiants en chaînes', async () => {
    const merged = mergeImports(await importAllFixtures());
    for (const l of merged.orderLines) {
      expect(typeof l.orderId).toBe('string');
      expect(Number.isInteger(l.orderAmountCents)).toBe(true);
      expect(Number.isInteger(l.linePaidCents)).toBe(true);
    }
    // Un identifiant TikTok dépasse Number.MAX_SAFE_INTEGER : il doit rester exact.
    const big = merged.orderLines.find((l) => BigInt(l.orderId) > BigInt(Number.MAX_SAFE_INTEGER));
    expect(big).toBeDefined();
    for (const l of merged.settlementLines) {
      expect(Number.isInteger(l.totalSettlementCents)).toBe(true);
      for (const v of Object.values(l.components)) expect(Number.isInteger(v)).toBe(true);
    }
  });

  it('les relevés : somme des lignes de chaque relevé = son total', async () => {
    const merged = mergeImports(await importAllFixtures());
    for (const s of merged.statements) {
      const sum = merged.settlementLines
        .filter((l) => l.statementId === s.statementId)
        .reduce((acc, l) => acc + l.totalSettlementCents, 0);
      expect(sum).toBe(s.totalCents);
    }
  });
});

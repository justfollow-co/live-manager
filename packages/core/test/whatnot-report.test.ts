import { describe, expect, it } from 'vitest';
import { listingKeyOf, moneyCents, orderLinesOf, sessionOf } from '../src/channels/whatnot/api-map';
import type { Order, OrderItem, Show } from '../src/channels/whatnot/api-schemas.gen';
import { parseReportDateTime, readFinancialReport } from '../src/channels/whatnot/report';
import { pathFor } from '../src/channels/whatnot/routes';
import { importFile } from '../src/engine/import';
import { isImportError } from '../src/errors';
import { readTabularFile } from '../src/files/read';
import { SETTLEMENT_FAMILIES } from '../src/model/schemas';
import { ctx } from './helpers';
import { reportCsv } from './whatnot-replay';

const HEADER = reportCsv.split('\r\n')[0] ?? '';
const COLUMNS = HEADER.split(',');

/** Une ligne de rapport : colonnes nommées, le reste vide ou à 0.0. */
function row(values: Record<string, string>): string {
  return COLUMNS.map(
    (c) => values[c] ?? (c.endsWith('_fee') || c.endsWith('_tax') ? '0.0' : ''),
  ).join(',');
}

function read(rows: Record<string, string>[]) {
  const text = [HEADER, ...rows.map(row)].join('\r\n');
  const table = readTabularFile('r.csv', new TextEncoder().encode(text)).tables[0];
  if (!table) throw new Error('tableau absent');
  return readFinancialReport(table, ctx.timeZone);
}

const base = {
  transaction_completed_at_utc: '2026-12-01 10:00:00.000000',
  order_placed_at_utc: '2026-11-30 20:00:00.123456',
  transaction_currency: 'EUR',
};

describe('rapport financier Whatnot (docs/02c §3)', () => {
  it('dates UTC sans fuseau, fraction facultative ; vide → null ; illisible → undefined', () => {
    expect(parseReportDateTime('2026-11-30 07:56:19.187000')?.toISOString()).toBe(
      '2026-11-30T07:56:19.187Z',
    );
    expect(parseReportDateTime('1970-01-01 00:00:00')?.toISOString()).toBe(
      '1970-01-01T00:00:00.000Z',
    );
    expect(parseReportDateTime('')).toBeNull();
    expect(parseReportDateTime('30/11/2026')).toBeUndefined();
  });

  it('vente : prix − commission − taxes − frais de paiement − port vendeur = montant', () => {
    const { lines } = read([
      {
        ...base,
        transaction_type: 'ORDER_EARNINGS',
        order_id: 'o1',
        ledger_transaction_id: 'l1',
        quantity_sold: '1',
        transaction_amount: '29.32',
        post_coupon_price: '34.0',
        commission_fee: '1.13',
        commission_tax: '0.23',
        processing_fee: '1.16',
        processing_fee_tax: '0.0',
        seller_shipping_charge: '2.16',
      },
    ]);
    const [l] = lines;
    expect(l?.families).toMatchObject({
      payment: 3400,
      commission: -113,
      payment_fees: -116,
      fee_taxes: -23,
      shipping: -216,
      other: 0,
    });
    expect(l?.amounts.fees).toBe(-252);
    expect(l?.amounts.adjustments).toBe(0);
    expect(l?.settledOn).toBe('2026-12-01');
    expect(l?.orderCreatedOn).toBe('2026-11-30');
  });

  it('remboursements, port, pourboire et type inconnu : jamais à la trappe', () => {
    const { lines } = read([
      {
        ...base,
        transaction_type: 'ORDER_REFUND',
        order_id: 'o1',
        ledger_transaction_id: 'a',
        transaction_amount: '-34.0',
      },
      {
        ...base,
        transaction_type: 'APPEALED_ORDER_REFUND',
        order_id: 'o1',
        ledger_transaction_id: 'b',
        transaction_amount: '34.0',
      },
      {
        ...base,
        transaction_type: 'ORDER_REFUND_SHIPPING_COSTS',
        order_id: 'o1',
        ledger_transaction_id: 'c',
        transaction_amount: '-3.54',
      },
      {
        ...base,
        transaction_type: 'CARRIER_ADJUSTMENT',
        order_id: 'o1',
        ledger_transaction_id: 'd',
        transaction_amount: '-1.20',
      },
      {
        ...base,
        transaction_type: 'TIP',
        order_placed_at_utc: '1970-01-01 00:00:00',
        livestream_id: 's1',
        ledger_transaction_id: 'e',
        transaction_amount: '10.0',
      },
      {
        ...base,
        transaction_type: 'NEW_THING',
        order_id: 'o1',
        ledger_transaction_id: 'f',
        transaction_amount: '-0.50',
      },
    ]);
    const by = new Map(lines.map((l) => [l.lineKey, l]));
    expect(by.get('a')?.families.refunds).toBe(-3400);
    expect(by.get('a')?.amounts.grossSalesRefund).toBe(-3400);
    expect(by.get('b')?.amounts.customerRefund).toBe(3400);
    expect(by.get('c')?.amounts.shippingNet).toBe(-354);
    expect(by.get('d')?.families.shipping).toBe(-120);
    const tip = by.get('e');
    expect([tip?.isOrderLine, tip?.orderId, tip?.referenceId, tip?.orderCreatedOn]).toEqual([
      false,
      null,
      's1',
      null,
    ]);
    expect(tip?.families.other).toBe(1000);
    expect(by.get('f')?.families.other).toBe(-50);
    for (const l of lines) {
      expect(SETTLEMENT_FAMILIES.reduce((s, k) => s + l.families[k], 0)).toBe(
        l.totalSettlementCents,
      );
    }
  });

  it('valeur illisible : signalée, ignorée ; ligne sans identifiant : signalée, écartée', () => {
    const { lines, warnings } = read([
      {
        ...base,
        transaction_type: 'TIP',
        ledger_transaction_id: 'x',
        transaction_amount: 'abc',
        quantity_sold: '1.5',
      },
      { ...base, transaction_type: 'TIP', ledger_transaction_id: '', transaction_amount: '1.0' },
      {
        ...base,
        transaction_completed_at_utc: 'hier',
        order_placed_at_utc: 'avant',
        transaction_type: 'TIP',
        ledger_transaction_id: 'y',
        transaction_amount: '1.0',
      },
    ]);
    expect(lines.map((l) => l.lineKey)).toEqual(['x', 'y']);
    expect(lines[0]?.qty).toBe(0);
    expect(lines[1]?.settledOn).toBeNull();
    expect(
      warnings
        .list()
        .map((w) => w.details.column)
        .sort(),
    ).toEqual([
      'ledger_transaction_id',
      'order_placed_at_utc',
      'quantity_sold',
      'transaction_amount',
      'transaction_completed_at_utc',
    ]);
  });

  it('colonne obligatoire absente : erreur claire, avec le tutoriel', async () => {
    const text = HEADER.replace('ledger_transaction_id', 'ledger') + '\r\n' + row({});
    const error = await importFile('r.csv', new TextEncoder().encode(text), ctx).catch(
      (e: unknown) => e,
    );
    expect(isImportError(error) && error.code).toBe('missing_column');
    expect(isImportError(error) && error.tutorialId).toBe('whatnot.financial_report');
  });
});

describe('commandes et lives Whatnot (docs/02c §4)', () => {
  const money = (amount: string) => ({ amount, currency: 'EUR' });
  const order: Order & { created_at: string } = {
    id: '1',
    url: null,
    status: 'completed',
    show_id: null,
    transaction_type: 'buy_it_now',
    buyer: { id: 'b', username: 'pseudo', display_name: null },
    amounts: {
      subtotal: money('30'),
      shipping: money('4.99'),
      tax: money('0.83'),
      applied_discount: { type: 'fixed_price', amount: money('3') },
      total: money('31.99'),
    },
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    cancelled_at: null,
  };
  const item = (
    id: string,
    price: string,
    qty: number,
    over: Partial<OrderItem> = {},
  ): OrderItem => ({
    id,
    order_id: '1',
    product_id: null,
    variant_id: null,
    product_external_id: null,
    variant_external_id: null,
    purchased_item: { title: `Lot ${id}`, description: null, sku: null },
    quantity: qty,
    unit_price: money(price),
    price_includes_tax: false,
    shipment_id: null,
    ...over,
  });

  it('coupon vendeur réparti au prorata, sans perdre un centime ; acheteuse jamais lue', () => {
    const lines = orderLinesOf(order, [item('a', '10', 2), item('b', '10', 1)]);
    expect(
      lines.map((l) => [l.subtotalBeforeCents, l.sellerDiscountCents, l.linePaidCents]),
    ).toEqual([
      [2000, 200, 1800],
      [1000, 100, 900],
    ]);
    expect(lines.every((l) => l.buyerKey === null && l.orderSource === 'other')).toBe(true);
    expect(JSON.stringify(lines)).not.toContain('pseudo');
  });

  it('paiement refusé : annulée, jamais payée ; montants lus par chaîne', () => {
    const [l] = orderLinesOf({ ...order, status: 'failed' }, [item('a', '30', 1)]);
    expect([l?.isCancelled, l?.neverPaid]).toEqual([true, true]);
    expect(moneyCents(money('1932.20'))).toBe(193_220);
    expect(moneyCents(null)).toBe(0);
    expect(() => moneyCents(money('1e3'))).toThrow(/illisible/);
  });

  it('clé de fiche : variante, produit, référence, titre normalisé', () => {
    expect(listingKeyOf(item('a', '1', 1, { variant_id: 'v', product_id: 'p' }))).toBe('variant:v');
    expect(listingKeyOf(item('a', '1', 1, { product_id: 'p' }))).toBe('product:p');
    expect(
      listingKeyOf(
        item('a', '1', 1, { purchased_item: { title: 'x', description: null, sku: ' S1 ' } }),
      ),
    ).toBe('sku:S1');
    expect(
      listingKeyOf(
        item('a', '1', 1, {
          purchased_item: { title: ' Pull  Rayé ', description: null, sku: null },
        }),
      ),
    ).toBe('title:pull rayé');
    expect(listingKeyOf(item('a', '1', 1, { purchased_item: null }))).toBe('title:');
  });

  it('live : début réel des chiffres, sinon première commande ; fin, sinon durée ; sinon rien', () => {
    const show: Show = {
      id: 's',
      title: 'Live',
      url: 'https://example.invalid',
      description: null,
      status: 'stopped',
      visibility: 'public',
      scheduled_start_at: null,
      ended_at: null,
      thumbnail: null,
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    };
    const first = new Date('2026-12-01T20:05:00.000Z');
    expect(sessionOf(show, undefined, undefined)).toBeNull();
    expect(sessionOf(show, undefined, first)).toMatchObject({
      startsAt: first,
      endsAt: null,
      stats: null,
    });
    const analytics = {
      show_id: 's',
      title: 'Live',
      start_time: '2026-12-01T20:00:00.000Z',
      started_by_username: null,
      calculation_status: 'PENDING' as const,
      sales: null,
      estimated_earnings: null,
      orders_count: null,
      average_order_value: null,
      giveaway_orders_count: null,
      giveaway_spend: null,
      show_impression_count: null,
      show_clickthrough_rate: null,
      buyers_count: null,
      first_time_buyers_count: null,
      returning_buyers_count: null,
      giveaway_winners_count: null,
      first_time_giveaway_winners_count: null,
      returning_giveaway_winners_count: null,
      buyer_shares_count: null,
      stream_minutes: 90,
      max_concurrent_viewers: null,
      total_views: null,
      distinct_viewers_count: null,
      average_rating: null,
    };
    expect(sessionOf(show, analytics, first)).toMatchObject({
      startsAt: new Date('2026-12-01T20:00:00.000Z'),
      endsAt: new Date('2026-12-01T21:30:00.000Z'),
      stats: null,
    });
  });

  it('chemins : identifiants encodés, paramètre manquant refusé', () => {
    expect(pathFor('/orders/{order_id}/items', { order_id: 'a/b' })).toBe('/orders/a%2Fb/items');
    expect(() => pathFor('/orders/{order_id}/items')).toThrow(/manquant/);
  });
});

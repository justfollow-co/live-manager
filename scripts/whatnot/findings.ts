import Papa from 'papaparse';
import type { Anonymizer, Json } from './anonymize';
import { decodedId, idShape } from './ids';

/**
 * Constats calculés sur les réponses **brutes**, avant anonymisation, pour répondre aux points de docs/02c §6.
 * Seuls des comptes, des formes et des noms de champs sortent d'ici : jamais une valeur d'identifiant, un pseudo
 * ou une URL. Les identifiants cités le sont par leur pseudonyme.
 */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const time = (v: unknown): number | null => {
  const s = str(v);
  const t = s === null ? Number.NaN : Date.parse(s);
  return Number.isFinite(t) ? t : null;
};
const HOUR = 3_600_000;

/** Centimes d'un montant décimal écrit en chaîne (« 42.00 », « -1,5 ») ; `null` si illisible. */
export function cents(v: unknown): number | null {
  const s = typeof v === 'number' ? String(v) : str(v);
  if (s === null) return null;
  const m = /^(-)?(\d+)(?:[.,](\d{1,2}))?$/.exec(s.trim());
  if (!m) return null;
  const value = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] ? -value : value;
}

const moneyCents = (v: unknown) => (isObj(v) ? cents(v.amount) : null);

function countBy<T>(xs: readonly T[], key: (x: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const x of xs) out[key(x)] = (out[key(x)] ?? 0) + 1;
  return out;
}

const topShapes = (ids: readonly string[]) =>
  Object.entries(countBy(ids, idShape))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([shape, n]) => `${shape} (${n})`);

/** Forme d'une valeur de cellule : chiffres → 9, lettres → a ; garde ponctuation et signes. */
const valueShape = (s: string) => s.replace(/\d/g, '9').replace(/\p{L}/gu, 'a');

const stats = (xs: readonly number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const r = (x: number) => Math.round(x * 10) / 10;
  return {
    min: r(s[0] ?? 0),
    median: r(s[Math.floor(s.length / 2)] ?? 0),
    max: r(s[s.length - 1] ?? 0),
    n: s.length,
  };
};

export interface RawRecording {
  recordedAt: Date;
  user: unknown;
  /** Corps des pages de `GET /orders`, dans l'ordre de lecture. */
  orderPages: unknown[];
  /** Lignes de chaque commande lue (identifiant brut → lignes). */
  items: Map<string, unknown[]>;
  shows: unknown[];
  analytics: unknown[];
  report: {
    window: { start: string; end: string };
    final: unknown;
    polls: number;
    statuses: string[];
  } | null;
  csv: string | null;
  products: unknown[];
  variants: unknown[];
  failures: { route: string; status: number; code: string | null }[];
}

const FEE_COLUMNS = [
  'transaction_amount',
  'buyer_paid',
  'seller_shipping_charge',
  'commission_fee',
  'commission_tax',
  'processing_fee',
  'processing_fee_tax',
  'coupon_cost',
  'post_coupon_price',
  'original_item_price',
  'cost_of_goods',
] as const;

export function computeFindings(raw: RawRecording, anon: Anonymizer, requests: number): Json {
  const orders = raw.orderPages.flatMap((p) => (isObj(p) && Array.isArray(p.data) ? p.data : []));
  const orderObjs = orders.filter(isObj);
  const csv = raw.csv === null ? null : parseCsv(raw.csv);
  const rows = csv?.rows ?? [];
  const col = (r: Record<string, string>, name: string) => r[name] ?? '';

  // Point 1 — format du CSV
  const point1: Json = csv && {
    delimiter: csv.delimiter,
    line_breaks: csv.linebreak === '\r\n' ? 'CRLF' : csv.linebreak === '\n' ? 'LF' : csv.linebreak,
    bom: csv.bom,
    quotes_present: csv.quoted,
    columns: csv.header,
    columns_missing_from_docs: DOC_COLUMNS.filter((c) => !csv.header.includes(c)),
    columns_not_in_docs: csv.header.filter((c) => !DOC_COLUMNS.includes(c)),
    rows: rows.length,
    transaction_types: countBy(rows, (r) => col(r, 'transaction_type') || '(vide)'),
    empty_cells: Object.fromEntries(
      csv.header.map((c) => [c, rows.filter((r) => col(r, c) === '').length]),
    ),
    number_shapes: Object.fromEntries(
      FEE_COLUMNS.filter((c) => csv.header.includes(c)).map((c) => [
        c,
        Object.entries(
          countBy(
            rows.filter((r) => col(r, c) !== ''),
            (r) => valueShape(col(r, c)),
          ),
        )
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([shape, n]) => `${shape} (${n})`),
      ]),
    ),
    signs_by_type: Object.fromEntries(
      FEE_COLUMNS.filter((c) => csv.header.includes(c)).map((c) => [
        c,
        countBy(
          rows.filter((r) => col(r, c) !== ''),
          (r) => {
            const v = cents(col(r, c));
            const sign = v === null ? 'illisible' : v < 0 ? 'négatif' : v > 0 ? 'positif' : 'zéro';
            return `${col(r, 'transaction_type')} ${sign}`;
          },
        ),
      ]),
    ),
    date_shapes: Object.fromEntries(
      ['transaction_completed_at_utc', 'order_placed_at_utc']
        .filter((c) => csv.header.includes(c))
        .map((c) => [c, [...new Set(rows.map((r) => valueShape(col(r, c))))].slice(0, 3)]),
    ),
  };

  // Point 2 — une ligne ORDER_EARNINGS par article ou par commande ?
  const earnings = rows.filter((r) => col(r, 'transaction_type') === 'ORDER_EARNINGS');
  const earningsByOrder = countBy(earnings, (r) => col(r, 'order_id'));
  const point2 = countBy(
    [...raw.items.entries()].filter(([id]) => earningsByOrder[reportKey(id, earningsByOrder)]),
    ([id, items]) =>
      `${items.length} ligne(s) d'articles → ${earningsByOrder[reportKey(id, earningsByOrder)] ?? 0} ligne(s) ORDER_EARNINGS`,
  );
  const skuMatches = (() => {
    let same = 0;
    let differ = 0;
    for (const [id, items] of raw.items) {
      const reportSkus = earnings
        .filter((r) => col(r, 'order_id') === reportKey(id, earningsByOrder))
        .map((r) => col(r, 'sku'));
      if (!reportSkus.length) continue;
      const apiSkus = items
        .filter(isObj)
        .map((i) => (isObj(i.purchased_item) ? (str(i.purchased_item.sku) ?? '') : ''));
      if (apiSkus.sort().join('|') === reportSkus.sort().join('|')) same += 1;
      else differ += 1;
    }
    return { same, differ };
  })();

  // Point 3 — identifiants du rapport = identifiants de l'API ?
  const apiOrderIds = orderObjs.map((o) => str(o.id)).filter((x): x is string => x !== null);
  const reportOrderIds = [...new Set(rows.map((r) => col(r, 'order_id')).filter(Boolean))];
  const showIds = [
    ...raw.shows.filter(isObj).map((s) => str(s.id)),
    ...orderObjs.map((o) => str(o.show_id)),
  ].filter((x): x is string => x !== null);
  const reportShowIds = [...new Set(rows.map((r) => col(r, 'livestream_id')).filter(Boolean))];
  const point3 = {
    api_order_id: topShapes(apiOrderIds),
    report_order_id: topShapes(reportOrderIds),
    report_order_ids_equal_to_api_id: reportOrderIds.filter((id) => apiOrderIds.includes(id))
      .length,
    report_order_ids_equal_to_decoded_api_id: reportOrderIds.filter((id) =>
      apiOrderIds.some((a) => decodedId(a)?.number === id),
    ).length,
    report_order_ids: reportOrderIds.length,
    api_show_id: topShapes([...new Set(showIds)]),
    report_livestream_id: topShapes(reportShowIds),
    report_livestream_ids_equal_to_api_id: reportShowIds.filter((id) => showIds.includes(id))
      .length,
    report_livestream_ids_equal_to_decoded_api_id: reportShowIds.filter((id) =>
      showIds.some((a) => decodedId(a)?.number === id),
    ).length,
    report_livestream_ids: reportShowIds.length,
  };

  // Point 4 — ordre de GET /orders, updated_at sur une annulation
  const sequence = (field: string) => {
    let violations = 0;
    for (let i = 1; i < orderObjs.length; i++) {
      const a = time(orderObjs[i - 1]?.[field]);
      const b = time(orderObjs[i]?.[field]);
      if (a !== null && b !== null && b > a) violations += 1;
    }
    return violations;
  };
  const cancelled = orderObjs.filter((o) => o.status === 'cancelled' || o.status === 'failed');
  const point4 = {
    pages: raw.orderPages.length,
    orders: orderObjs.length,
    statuses: countBy(orderObjs, (o) => String(o.status)),
    out_of_order_by_created_at: sequence('created_at'),
    out_of_order_by_updated_at: sequence('updated_at'),
    cancelled_updated_at_vs_cancelled_at: countBy(cancelled, (o) => {
      const u = time(o.updated_at);
      const c = time(o.cancelled_at);
      if (u === null || c === null) return 'date absente';
      return u === c ? 'égales' : u > c ? 'mise à jour après' : 'mise à jour avant';
    }),
  };

  // Point 5 — délai entre la commande et son apparition dans le rapport
  const window = raw.report?.window;
  const inWindow = (o: Obj) => {
    const t = time(o.created_at);
    return (
      window !== undefined &&
      t !== null &&
      t >= Date.parse(window.start) &&
      t <= Date.parse(window.end)
    );
  };
  const completedInWindow = orderObjs.filter((o) => o.status === 'completed' && inWindow(o));
  const reportOrderSet = new Set(reportOrderIds);
  const inReport = (o: Obj) => {
    const id = str(o.id) ?? '';
    return reportOrderSet.has(id) || reportOrderSet.has(decodedId(id)?.number ?? '\u0000');
  };
  const delays: number[] = [];
  for (const o of completedInWindow.filter(inReport)) {
    const id = str(o.id) ?? '';
    const created = time(o.created_at);
    const lines = earnings.filter(
      (r) => col(r, 'order_id') === id || col(r, 'order_id') === decodedId(id)?.number,
    );
    for (const r of lines) {
      const done = time(col(r, 'transaction_completed_at_utc').replace(' ', 'T'));
      if (created !== null && done !== null) delays.push((done - created) / HOUR);
    }
  }
  const point5 = {
    report_window: window ?? null,
    completed_orders_created_in_window: completedInWindow.length,
    found_in_report: completedInWindow.filter(inReport).length,
    missing_by_age_hours: countBy(
      completedInWindow.filter((o) => !inReport(o)),
      (o) => {
        const age = (raw.recordedAt.getTime() - (time(o.created_at) ?? 0)) / HOUR;
        return age < 24 ? '< 24 h' : age < 48 ? '24–48 h' : age < 168 ? '2–7 j' : '> 7 j';
      },
    ),
    hours_from_order_to_transaction_completed: stats(delays),
  };

  // Point 6 — validité de report_url (noms de paramètres seulement, jamais la signature)
  const final = raw.report?.final;
  const url = isObj(final) ? str(final.report_url) : null;
  const point6 = url
    ? (() => {
        const u = new URL(url);
        const expires =
          u.searchParams.get('X-Amz-Expires') ?? u.searchParams.get('Expires') ?? null;
        return {
          host: u.host,
          query_parameter_names: [...u.searchParams.keys()],
          expires_parameter: expires !== null && /^\d+$/.test(expires) ? Number(expires) : null,
        };
      })()
    : null;

  // Point 7 — début réel, durée
  const showsById = new Map(raw.shows.filter(isObj).map((s) => [str(s.id) ?? '', s]));
  const point7 = raw.analytics.filter(isObj).map((a) => {
    const show = showsById.get(str(a.show_id) ?? '');
    const start = time(a.start_time);
    const scheduled = show ? time(show.scheduled_start_at) : null;
    const ended = show ? time(show.ended_at) : null;
    const minutes = (x: number | null, y: number | null) =>
      x === null || y === null ? null : Math.round((x - y) / 60_000);
    return {
      show: anon.pseudonym('show', a.show_id),
      status: show ? String(show.status) : null,
      calculation_status: str(a.calculation_status),
      start_minus_scheduled_minutes: minutes(start, scheduled),
      stream_minutes: typeof a.stream_minutes === 'number' ? a.stream_minutes : null,
      ended_minus_start_minutes: minutes(ended, start),
    };
  });

  // Point 9 — taxe et TVA
  const items = [...raw.items.values()].flat().filter(isObj);
  const user = isObj(raw.user) ? raw.user : {};
  const identity = countBy(orderObjs, (o) => {
    const a = isObj(o.amounts) ? o.amounts : {};
    const parts = [a.subtotal, a.shipping, a.tax, a.total].map(moneyCents);
    if (parts.some((x) => x === null)) return 'montant absent';
    const [subtotal = 0, shipping = 0, tax = 0, total = 0] = parts as number[];
    const discount = isObj(a.applied_discount) ? (moneyCents(a.applied_discount.amount) ?? 0) : 0;
    if (total === subtotal + shipping + tax) return 'total = sous-total + port + taxe';
    if (total === subtotal + shipping + tax - discount)
      return 'total = sous-total + port + taxe − remise';
    if (total === subtotal + shipping) return 'total = sous-total + port (taxe à part)';
    return 'autre';
  });
  const point9 = {
    seller_country: str(user.country_code),
    seller_currency: str(user.seller_currency),
    orders_with_tax: orderObjs.filter(
      (o) => (moneyCents(isObj(o.amounts) ? o.amounts.tax : null) ?? 0) > 0,
    ).length,
    orders: orderObjs.length,
    order_currencies: countBy(orderObjs, (o) =>
      isObj(o.amounts) && isObj(o.amounts.total) ? String(o.amounts.total.currency) : '?',
    ),
    price_includes_tax: countBy(items, (i) => String(i.price_includes_tax ?? null)),
    total_identity: identity,
  };

  return {
    recorded_at: raw.recordedAt.toISOString(),
    requests,
    failures: raw.failures,
    unknown_fields: Object.fromEntries(
      [...anon.unknownFields].map(([type, fields]) => [type, [...fields].sort()]),
    ),
    report: raw.report && { polls: raw.report.polls, statuses: raw.report.statuses },
    point_1_csv_format: point1,
    point_2_earnings_lines_per_order: { by_item_count: point2, skus: skuMatches },
    point_3_identifiers: point3,
    point_4_orders_order: point4,
    point_5_report_delay: point5,
    point_6_report_url: point6,
    point_7_show_timing: point7,
    point_9_tax: point9,
  } as unknown as Json;
}

/** Clé du rapport pour un identifiant de commande de l'API : la même, ou son numéro décodé. */
function reportKey(apiId: string, byOrder: Readonly<Record<string, number>>): string {
  if (byOrder[apiId] !== undefined) return apiId;
  return decodedId(apiId)?.number ?? apiId;
}

/** Colonnes du rapport financier selon docs/02c §3. */
export const DOC_COLUMNS: readonly string[] = [
  'transaction_completed_at_utc',
  'order_placed_at_utc',
  'seller_id',
  'transaction_type',
  'transaction_message',
  'order_id',
  'listing_title',
  'listing_description',
  'product_category',
  'buy_format',
  'sale_type',
  'quantity_sold',
  'sku',
  'cost_of_goods',
  'livestream_id',
  'livestream_title',
  'buyer_name',
  'buyer_state',
  'buyer_country',
  'shipment_id',
  'transaction_currency',
  'transaction_amount',
  'buyer_paid',
  'original_item_price',
  'coupon_cost',
  'post_coupon_price',
  'seller_shipping_charge',
  'commission_fee',
  'commission_tax',
  'processing_fee',
  'processing_fee_tax',
  'ledger_transaction_id',
];

export function parseCsv(text: string): {
  header: string[];
  rows: Record<string, string>[];
  delimiter: string;
  linebreak: string;
  bom: boolean;
  quoted: boolean;
} {
  const bom = text.startsWith('\uFEFF');
  const parsed = Papa.parse<string[]>(bom ? text.slice(1) : text, { skipEmptyLines: true });
  const [header = [], ...data] = parsed.data;
  const names = header.map((h) => h.trim());
  return {
    header: names,
    rows: data.map((r) => Object.fromEntries(names.map((n, i) => [n, r[i] ?? '']))),
    delimiter: parsed.meta.delimiter,
    linebreak: parsed.meta.linebreak,
    bom,
    quoted: text.includes('"'),
  };
}

import { describe, expect, it } from 'vitest';
import { Anonymizer } from '../whatnot/anonymize';
import { createClient, redact, retryAfterMs } from '../whatnot/client';
import { DOC_COLUMNS, parseCsv } from '../whatnot/findings';
import { decodedId, encodeId } from '../whatnot/ids';
import { checkOutputs, DEFAULT_OPTIONS, record, UnsafeOutputError } from '../whatnot/record';
import type { FileSystem } from '../whatnot/record';
import { allowedRoute, WHATNOT_API_BASE } from '../whatnot/routes';

/** Fausse clé, évidemment fausse : jamais une vraie clé dans un test (CLAUDE.md règle 13). */
const KEY = 'wn_pat_tk_FAUSSE_CLE_DE_TEST_0000';

const ORDER_A = encodeId('Order', '4815162342');
const ORDER_B = encodeId('Order', '4815162399');
const SHOW = encodeId('LiveStream', '9988776655');
const REPORT = '3f0c2a1e-9b7d-4c3e-8a2f-1d2e3f4a5b6c';
const SIGNED =
  'https://files.reports.test/r.csv?X-Amz-Expires=3600&X-Amz-Signature=SIGNATURE987654';
const money = (amount: string) => ({ amount, currency: 'EUR' });

const PII = [
  KEY,
  'boutique_lea',
  'Léa Martin',
  'cliente_zoe',
  'Zoé Dupont',
  'zoe@mail.fr',
  '06 12 34 56 78',
  '4815162342',
  '9988776655',
  ORDER_A,
  SHOW,
  REPORT,
  'SIGNATURE987654',
  '12 rue des Lilas',
  'Soirée pulls de Léa',
];

function order(id: string, status: string, created: string) {
  return {
    id,
    url: `https://www.whatnot.com/order/${id}`,
    status,
    show_id: SHOW,
    transaction_type: 'auction',
    buyer: {
      id: encodeId('User', '11223344'),
      username: 'cliente_zoe',
      display_name: 'Zoé Dupont',
    },
    amounts: {
      subtotal: money('40.00'),
      shipping: money('5.00'),
      tax: money('0.00'),
      applied_discount: null,
      total: money('45.00'),
    },
    created_at: created,
    updated_at: created,
    cancelled_at: status === 'cancelled' ? created : null,
    shipping_address: { line1: '12 rue des Lilas' },
  };
}

function item(id: string, orderId: string, sku: string) {
  return {
    id,
    order_id: orderId,
    product_id: encodeId('Product', '555555'),
    variant_id: encodeId('Variant', '666666'),
    product_external_id: null,
    variant_external_id: null,
    purchased_item: { title: 'Pull rayé', description: 'Écris à zoe@mail.fr', sku },
    quantity: 1,
    unit_price: money('20.00'),
    price_includes_tax: true,
    shipment_id: null,
  };
}

const CSV_ROWS = [
  { transaction_type: 'ORDER_EARNINGS', sku: 'PULL-RAYE-M', amount: '17.10', ledger: '700001' },
  { transaction_type: 'ORDER_EARNINGS', sku: 'PULL-RAYE-L', amount: '17.10', ledger: '700002' },
  { transaction_type: 'SHIPPING_CHARGE', sku: '', amount: '-4.50', ledger: '700003' },
];
const CSV =
  `\uFEFF${DOC_COLUMNS.join(',')}\r\n` +
  CSV_ROWS.map((r) =>
    DOC_COLUMNS.map((c) => {
      const values: Record<string, string> = {
        transaction_completed_at_utc: '2026-11-20 21:00:00',
        order_placed_at_utc: '2026-11-17 20:10:00',
        seller_id: '7771234',
        transaction_type: r.transaction_type,
        transaction_message: 'Merci cliente_zoe !',
        order_id: '4815162342',
        listing_title: 'Pull rayé',
        listing_description: 'Belle maille',
        sku: r.sku,
        livestream_id: '9988776655',
        livestream_title: 'Soirée pulls de Léa',
        buyer_name: 'cliente_zoe',
        buyer_state: 'Île-de-France',
        buyer_country: 'FR',
        transaction_currency: 'EUR',
        transaction_amount: r.amount,
        commission_fee: r.transaction_type === 'ORDER_EARNINGS' ? '-2.00' : '',
        ledger_transaction_id: r.ledger,
      };
      return values[c] ?? '';
    }).join(','),
  ).join('\r\n');

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  at: number;
}

function fakeWorld() {
  let now = Date.parse('2026-12-07T10:00:00Z');
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const logs: string[] = [];
  const written = new Map<string, string>();
  let reportPolls = 0;
  let throttled = false;

  const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers });

  const fetchFake = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    calls.push({
      url: url.toString(),
      method,
      headers: { ...(init?.headers as Record<string, string>) },
      at: now,
    });
    if (url.host === 'files.reports.test') return new Response(CSV, { status: 200 });
    const path = url.pathname.replace('/seller-api/rest/v2', '');
    if (path === '/users/me') {
      if (!throttled) {
        throttled = true;
        return new Response('', { status: 429, headers: { 'retry-after': '2' } });
      }
      return reply({
        id: encodeId('User', '7771234'),
        username: 'boutique_lea',
        display_name: 'Léa Martin',
        image: { id: 'm1', url: 'https://img.test/lea.png', alt: 'Léa Martin' },
        seller_currency: 'EUR',
        country_code: 'FR',
        can_go_live: true,
        secret_extra: 'boutique_lea',
      });
    }
    if (path === '/orders') {
      return url.searchParams.get('cursor')
        ? reply({
            data: [order(ORDER_B, 'cancelled', '2026-11-16T19:00:00.000Z')],
            next_cursor: null,
          })
        : reply({
            data: [order(ORDER_A, 'completed', '2026-11-17T20:10:00.000Z')],
            next_cursor: 'Y3Vyc29yOjE=',
          });
    }
    if (path === `/orders/${encodeURIComponent(ORDER_A)}/items`) {
      return reply({
        data: [item('it1', ORDER_A, 'PULL-RAYE-M'), item('it2', ORDER_A, 'PULL-RAYE-L')],
        next_cursor: null,
      });
    }
    if (path === `/orders/${encodeURIComponent(ORDER_B)}/items`) {
      return reply({ data: [item('it3', ORDER_B, 'PULL-RAYE-M')], next_cursor: null });
    }
    if (path === '/shows') {
      return reply({
        data:
          url.searchParams.get('status') === 'ended'
            ? [
                {
                  id: SHOW,
                  title: 'Soirée pulls de Léa',
                  url: 'https://www.whatnot.com/live/x',
                  description: 'Appelle le 06 12 34 56 78',
                  status: 'ended',
                  visibility: 'public',
                  scheduled_start_at: '2026-11-17T19:00:00.000Z',
                  ended_at: '2026-11-17T21:30:00.000Z',
                  thumbnail: null,
                  created_at: '2026-11-10T10:00:00.000Z',
                  updated_at: '2026-11-17T21:30:00.000Z',
                },
              ]
            : [],
        next_cursor: null,
      });
    }
    if (path === `/analytics/shows/${encodeURIComponent(SHOW)}`) {
      return reply({
        show_id: SHOW,
        title: 'Soirée pulls de Léa',
        start_time: '2026-11-17T19:12:00.000Z',
        started_by_username: 'boutique_lea',
        calculation_status: 'GENERATED',
        sales: money('40.00'),
        stream_minutes: 138,
        first_time_buyers_count: 1,
        returning_buyers_count: 0,
      });
    }
    if (path === '/reports' && method === 'POST') {
      return reply(
        {
          id: REPORT,
          report_type: 'seller_financial_report',
          status: 'pending',
          report_url: null,
          created_at: 'x',
          updated_at: 'x',
        },
        201,
      );
    }
    if (path === `/reports/${REPORT}`) {
      reportPolls += 1;
      const done = reportPolls >= 3;
      return reply({
        id: REPORT,
        report_type: 'seller_financial_report',
        status: done ? 'completed' : 'in_progress',
        report_url: done ? SIGNED : null,
        created_at: 'x',
        updated_at: 'x',
      });
    }
    if (path === '/products') {
      return reply({
        data: [
          {
            id: encodeId('Product', '555555'),
            title: 'Pull rayé',
            description: 'Doux',
            url: 'https://www.whatnot.com/p',
            category: null,
            attributes: [],
            options: [],
            media: [{ id: 'x', url: 'https://img.test/p.png', alt: null }],
            dimension_profile: null,
            hazardous_material: null,
            created_at: 'x',
            updated_at: 'x',
          },
        ],
        next_cursor: null,
      });
    }
    if (path === `/products/${encodeURIComponent(encodeId('Product', '555555'))}/variants`) {
      return reply({
        data: [
          {
            id: encodeId('Variant', '666666'),
            product_id: encodeId('Product', '555555'),
            sku: 'PULL-RAYE-M',
            external_id: null,
            selected_options: [],
            price: money('20.00'),
            country_of_origin: null,
            inventory: { available_quantity: 3 },
            media: [],
          },
        ],
        next_cursor: null,
      });
    }
    return reply({ error: { code: 'not-found' } }, 404);
  };

  const fs: FileSystem = {
    // Noms du premier niveau du dossier de sortie (fichiers et dossiers), comme `readdir`.
    list: async (dir) => [
      ...new Set(
        [...written.keys()]
          .filter((p) => p.startsWith(`${dir}/`))
          .map((p) => p.slice(dir.length + 1).split('/')[0] ?? ''),
      ),
    ],
    remove: async (path) => {
      for (const p of [...written.keys()])
        if (p === path || p.startsWith(`${path}/`)) written.delete(p);
    },
    mkdir: async () => undefined,
    write: async (path, content) => {
      written.set(path, content);
    },
  };

  const deps = {
    fetch: fetchFake as typeof fetch,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      now += ms;
    },
    now: () => now,
    log: (m: string) => logs.push(m),
    fs,
  };
  return { deps, calls, sleeps, logs, written };
}

const options = (over: Partial<typeof DEFAULT_OPTIONS> = {}) => ({
  ...DEFAULT_OPTIONS,
  outDir: 'out',
  reportEnd: new Date('2026-11-23T23:59:59.999Z'),
  ...over,
});

describe('enregistrement de l’API Whatnot (docs/05 étape 3)', () => {
  it('n’appelle que les routes autorisées, la clé seulement vers l’API, à 4 requêtes par seconde', async () => {
    const w = fakeWorld();
    await record(KEY, options(), w.deps);
    const api = w.calls.filter((c) => c.url.startsWith(WHATNOT_API_BASE));
    const other = w.calls.filter((c) => !c.url.startsWith(WHATNOT_API_BASE));
    for (const c of api) {
      const path = new URL(c.url).pathname.replace('/seller-api/rest/v2', '');
      expect(allowedRoute(c.method, path), `${c.method} ${path}`).not.toBeNull();
      expect(c.headers.Authorization).toBe(`Bearer ${KEY}`);
    }
    expect(api.filter((c) => c.method !== 'GET').map((c) => c.url)).toEqual([
      `${WHATNOT_API_BASE}/reports`,
    ]);
    // le CSV se télécharge sans la clé
    expect(other).toHaveLength(1);
    expect(JSON.stringify(other[0]?.headers)).not.toContain(KEY);
    for (let i = 1; i < w.calls.length; i++) {
      expect((w.calls[i]?.at ?? 0) - (w.calls[i - 1]?.at ?? 0)).toBeGreaterThanOrEqual(250);
    }
    expect(w.sleeps).toContain(2000); // Retry-After du 429
  });

  it('rien d’identifiant dans les fichiers ni dans la console', async () => {
    const w = fakeWorld();
    const result = await record(KEY, options({ hideShowTitles: true }), w.deps);
    expect(result.files[0]).toBe('users_me.json');
    expect(result.files).toContain('reports/financial.csv');
    expect(result.files).toContain('findings.json');
    expect(result.files).toContain('manifest.json');
    const all = [...w.written.values()].join('\n') + w.logs.join('\n');
    for (const secret of PII) expect(all, secret).not.toContain(secret);
  });

  it('pseudonymes de même forme, cohérents entre l’API et le rapport', async () => {
    const w = fakeWorld();
    await record(KEY, options(), w.deps);
    const file = (name: string) => {
      const entry = [...w.written].find(([path]) => path.endsWith(name));
      if (!entry) throw new Error(name);
      return entry[1];
    };
    const page = JSON.parse(file('orders/page-001.json')) as {
      data: { id: string; buyer: { username: string } }[];
    };
    const id = page.data[0]?.id ?? '';
    const decoded = decodedId(id);
    expect(decoded?.type).toBe('Order');
    expect(decoded?.number).toHaveLength('4815162342'.length);
    expect(page.data[0]?.buyer.username).toMatch(/^acheteuse_\d{4}$/);
    const manifest = JSON.parse(file('manifest.json')) as {
      requests: { method: string; path: string; status: number; file: string }[];
    };
    const itemsEntry = manifest.requests.find((r) => r.path.endsWith('/items'));
    expect(itemsEntry?.path).toBe(`/orders/${encodeURIComponent(id)}/items`);
    expect(itemsEntry?.file).toBe(`order_items/${id}.json`);
    const items = JSON.parse(file(itemsEntry?.file ?? '?')) as { data: { order_id: string }[] };
    expect(items.data[0]?.order_id).toBe(id);
    const csv = parseCsv(file('reports/financial.csv'));
    expect(csv.delimiter).toBe(',');
    expect(csv.rows[0]?.order_id).toBe(decoded?.number);
    expect(csv.rows[0]?.buyer_name).toBe('');
    expect(csv.rows[0]?.listing_description).toBe('[texte retiré : 12 caractères]');
    expect(csv.rows[0]?.transaction_message).toBe('Merci [retiré] !');
    expect(csv.rows[0]?.transaction_completed_at_utc).toBe('2026-11-20 21:00:00');
    expect(csv.rows[2]?.transaction_amount).toBe('-4.50');
    // titres de lives gardés sans --hide-show-titles (un prénom seul n'est pas connu comme sensible)
    expect(csv.rows[0]?.livestream_title).toBe('Soirée pulls de Léa');
  });

  it('constats pour docs/02c §6, sans valeur identifiante', async () => {
    const w = fakeWorld();
    await record(KEY, options(), w.deps);
    const entry = [...w.written].find(([path]) => path.endsWith('findings.json'));
    const f = JSON.parse(entry?.[1] ?? '{}') as Record<string, Record<string, unknown>>;
    expect(f.point_1_csv_format?.delimiter).toBe(',');
    expect(f.point_1_csv_format?.line_breaks).toBe('CRLF');
    expect(f.point_1_csv_format?.bom).toBe(true);
    expect(f.point_2_earnings_lines_per_order?.by_item_count).toEqual({
      "2 ligne(s) d'articles → 2 ligne(s) ORDER_EARNINGS": 1,
    });
    expect(f.point_3_identifiers?.report_order_ids_equal_to_api_id).toBe(0);
    expect(f.point_3_identifiers?.report_order_ids_equal_to_decoded_api_id).toBe(1);
    expect(f.point_3_identifiers?.report_livestream_ids_equal_to_decoded_api_id).toBe(1);
    expect(f.point_4_orders_order?.cancelled_updated_at_vs_cancelled_at).toEqual({ égales: 1 });
    expect(f.point_5_report_delay?.found_in_report).toBe(1);
    expect(f.point_6_report_url).toEqual({
      host: 'files.reports.test',
      query_parameter_names: ['X-Amz-Expires', 'X-Amz-Signature'],
      expires_parameter: 3600,
    });
    expect(f.point_7_show_timing).toEqual([
      expect.objectContaining({
        start_minus_scheduled_minutes: 12,
        stream_minutes: 138,
        ended_minus_start_minutes: 138,
      }),
    ]);
    expect(f.unknown_fields).toEqual({ Order: ['shipping_address'], User: ['secret_extra'] });
    expect(f.report).toEqual({ polls: 3, statuses: ['pending', 'in_progress', 'completed'] });
  });

  it('manifeste : chaque requête dans l’ordre, son statut et le fichier de sa réponse', async () => {
    const w = fakeWorld();
    const result = await record(KEY, options(), w.deps);
    const entry = [...w.written].find(([path]) => path.endsWith('/manifest.json'));
    const m = JSON.parse(entry?.[1] ?? '{}') as {
      base_url: string;
      request_count: number;
      requests: { method: string; path: string; status: number; file: string }[];
    };
    expect(m.base_url).toBe('https://api.whatnot.com/seller-api/rest/v2');
    expect(m.requests[0]).toMatchObject({ method: 'GET', path: '/users/me', status: 200 });
    expect(m.requests.filter((r) => r.method === 'POST').map((r) => r.file)).toEqual([
      'reports/create.json',
    ]);
    for (const r of m.requests) expect(result.files).toContain(r.file);
    expect(new Set(m.requests.map((r) => r.file)).size).toBe(m.requests.length);
  });

  it('ne remplace un enregistrement existant qu’avec --overwrite', async () => {
    const w = fakeWorld();
    await record(KEY, options(), w.deps);
    await expect(record(KEY, options(), w.deps)).rejects.toThrow(/--overwrite/);
    // Remplacé : il ne reste que les fichiers du nouvel enregistrement, sans fichier périmé.
    const again = await record(KEY, options({ overwrite: true }), w.deps);
    expect([...w.written.keys()].sort()).toEqual(again.files.map((f) => `out/${f}`).sort());
  });
});

describe('garde-fous', () => {
  it('rien n’est écrit si une valeur d’origine apparaît', () => {
    const files = [{ name: 'a.json', content: `{"x":"${KEY}"}` }];
    expect(() => checkOutputs(files, KEY, [], [])).toThrow(UnsafeOutputError);
    expect(() =>
      checkOutputs([{ name: 'a', content: 'id 4815162342' }], KEY, ['4815162342'], []),
    ).toThrow(/identifiant/);
    // un numéro d'origine au milieu d'un nombre plus long n'est pas lui
    expect(() =>
      checkOutputs([{ name: 'a', content: '948151623421' }], KEY, ['4815162342'], []),
    ).not.toThrow();
    expect(() =>
      checkOutputs([{ name: 'a', content: 'par cliente_zoe' }], KEY, [], ['cliente_zoe']),
    ).toThrow(/pseudo/);
    try {
      checkOutputs(files, KEY, [], []);
    } catch (e) {
      expect(String(e)).not.toContain(KEY);
    }
  });

  it('la clé est retirée de tout message', () => {
    expect(redact(`échec ${KEY} !`, KEY)).toBe('échec [clé masquée] !');
  });

  it('Retry-After en secondes ou en date', () => {
    expect(retryAfterMs('3', 0)).toBe(3000);
    expect(retryAfterMs(new Date(10_000).toUTCString(), 4_000)).toBe(6_000);
    expect(retryAfterMs(null, 0)).toBe(5000);
  });

  it('401 : arrêt avec un message clair, sans la clé', async () => {
    const client = createClient(KEY, {
      fetch: (async () => new Response('', { status: 401 })) as typeof fetch,
      sleep: async () => undefined,
      now: () => 0,
      log: () => undefined,
    });
    await expect(client.request('GET', '/users/me')).rejects.toThrow(/refuse la clé/);
    await expect(client.request('POST', '/users/disconnect')).rejects.toThrow(/interdite/);
  });

  it('nettoyage : dates, montants et codes EAN intacts ; e-mails et téléphones retirés', () => {
    const a = new Anonymizer({ hideShowTitles: false });
    a.markSensitive('123'); // sans lettre : ignoré
    expect(a.scrub('2026-11-17T20:00:00.000Z 123.45 3760123456789')).toBe(
      '2026-11-17T20:00:00.000Z 123.45 3760123456789',
    );
    expect(a.scrub('zoe@mail.fr, +33 6 12 34 56 78, 0612345678')).toBe(
      '[e-mail retiré], [numéro retiré], [numéro retiré]',
    );
  });
});

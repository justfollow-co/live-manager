import { describe, expect, it } from 'vitest';
import { nextCursor, plan } from '../src/channels/whatnot/api-plan';
import type { WhatnotCursor } from '../src/channels/whatnot/api-plan';
import { ALLOWED_ROUTES, SYNC } from '../src/channels/whatnot/constants';
import { route } from '../src/channels/whatnot/routes';
import { whatnotAdapter } from '../src/channels/whatnot';
import type { ApiRequest, ApiResponse, SyncCursor } from '../src/channels/types';
import { ctx } from './helpers';
import { reportCsv } from './whatnot-replay';

/**
 * Faux compte Whatnot en mémoire : répond aux requêtes planifiées comme l'API (pagination par curseur, plus
 * récent d'abord, rapport asynchrone). Aucun réseau.
 */
interface World {
  orders: { id: string; created_at: string; updated_at: string; show_id: string | null }[];
  shows: { id: string; status: 'ended' | 'live' | 'stopped' }[];
  analyticsStatus: 'GENERATED' | 'PENDING';
  /** Statuts successifs du rapport à chaque interrogation. */
  reportStatuses: ('pending' | 'in_progress' | 'completed')[];
}

const DAY = 86_400_000;
const money = (amount: string) => ({ amount, currency: 'EUR' });

function makeWorld(now: Date, count: number, spacingMs: number): World {
  return {
    orders: Array.from({ length: count }, (_, i) => {
      const t = new Date(now.getTime() - (i + 1) * spacingMs).toISOString();
      return { id: `o${i}`, created_at: t, updated_at: t, show_id: i % 2 ? 's1' : null };
    }),
    shows: [
      { id: 's1', status: 'ended' },
      { id: 's2', status: 'live' },
      { id: 's3', status: 'stopped' },
    ],
    analyticsStatus: 'GENERATED',
    reportStatuses: ['pending', 'in_progress', 'completed'],
  };
}

const ANALYTICS_FIELDS = [
  'sales',
  'estimated_earnings',
  'orders_count',
  'average_order_value',
  'giveaway_orders_count',
  'giveaway_spend',
  'show_impression_count',
  'show_clickthrough_rate',
  'buyers_count',
  'first_time_buyers_count',
  'returning_buyers_count',
  'giveaway_winners_count',
  'first_time_giveaway_winners_count',
  'returning_giveaway_winners_count',
  'buyer_shares_count',
  'stream_minutes',
  'max_concurrent_viewers',
  'total_views',
  'distinct_viewers_count',
  'average_rating',
];

function page<T>(list: readonly T[], query: Readonly<Record<string, string>>) {
  const start = Number(query.cursor ?? '0');
  const end = start + Number(query.limit ?? '10');
  return { data: list.slice(start, end), next_cursor: end < list.length ? String(end) : null };
}

function answer(world: World, r: ApiRequest, polls: { n: number }): unknown {
  if (r.kind === 'file') return reportCsv;
  const template = route(r.method, r.path);
  const segments = r.path.split('/');
  // `/orders/{id}/items` → 3ᵉ segment ; `/analytics/shows/{id}`, `/reports/{id}` → dernier.
  const id = decodeURIComponent(
    (template?.endsWith('/items') ? segments[2] : segments.at(-1)) ?? '',
  );
  switch (template) {
    case '/users/me':
      return {
        id: 'u',
        username: 'v',
        display_name: null,
        image: null,
        seller_currency: 'EUR',
        country_code: 'FR',
        can_go_live: true,
      };
    case '/orders':
      return page(
        world.orders.map((o) => ({
          ...o,
          url: null,
          status: 'completed',
          transaction_type: 'auction',
          buyer: null,
          amounts: {
            subtotal: money('10'),
            shipping: money('0'),
            tax: money('0'),
            applied_discount: null,
            total: money('10'),
          },
          cancelled_at: null,
        })),
        r.query,
      );
    case '/orders/{order_id}/items':
      return page(
        [
          {
            id: `i-${id}`,
            order_id: id,
            product_id: 'p1',
            variant_id: null,
            product_external_id: null,
            variant_external_id: null,
            purchased_item: { title: 'Lot', description: null, sku: null },
            quantity: 1,
            unit_price: money('10'),
            price_includes_tax: false,
            shipment_id: null,
          },
        ],
        r.query,
      );
    case '/shows':
      return page(
        world.shows
          .filter((s) => s.status === r.query.status)
          .map((s) => ({
            id: s.id,
            title: 'Live',
            url: 'https://example.invalid',
            description: null,
            status: s.status,
            visibility: 'public',
            scheduled_start_at: null,
            ended_at: null,
            thumbnail: null,
            created_at: '2026-12-01T00:00:00.000Z',
            updated_at: '2026-12-01T00:00:00.000Z',
          })),
        r.query,
      );
    case '/analytics/shows/{show_id}':
      return {
        ...Object.fromEntries(ANALYTICS_FIELDS.map((f) => [f, null])),
        show_id: id,
        title: 'Live',
        start_time: '2026-12-01T20:00:00.000Z',
        started_by_username: null,
        calculation_status: world.analyticsStatus,
      };
    case '/reports':
    case '/reports/{report_id}': {
      const status =
        template === '/reports'
          ? 'pending'
          : (world.reportStatuses[Math.min(polls.n++, world.reportStatuses.length - 1)] ??
            'pending');
      return {
        id: 'r1',
        report_type: 'seller_financial_report',
        status,
        report_parameters: null,
        report_url: status === 'completed' ? 'https://example.invalid/r.csv' : null,
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
      };
    }
    default:
      throw new Error(`Route refusée : ${r.method} ${r.path}`);
  }
}

/** Ce que feraient les services : boucle plan → requêtes → réponses, jusqu'à ce que le plan soit vide. */
function sync(world: World, cursor: SyncCursor | null, now: Date) {
  const responses: ApiResponse[] = [];
  const rounds: ApiRequest[][] = [];
  const polls = { n: 0 };
  for (let guard = 0; guard < 1_000; guard++) {
    const requests = plan(cursor, responses, now);
    if (requests.length === 0) break;
    rounds.push(requests);
    for (const request of requests) {
      responses.push({
        request,
        status: 200,
        body: answer(world, request, polls),
        receivedAt: now,
      });
    }
  }
  const requests = rounds.flat();
  return { responses, rounds, requests, cursor: nextCursor(responses, cursor, now) };
}

const NOW = new Date('2026-12-07T12:00:00.000Z');
const apiOnly = (rs: readonly ApiRequest[]) =>
  rs.filter((r): r is Extract<ApiRequest, { kind: 'api' }> => r.kind === 'api');

describe('Whatnot : synchronisation planifiée (docs/02c §4)', () => {
  it('vérifie la clé avant toute autre requête', () => {
    expect(plan(null, [], NOW)).toEqual([
      { kind: 'api', id: 'me', method: 'GET', path: '/users/me', query: {} },
    ]);
  });

  it('première fois : toutes les pages, les lignes, les lives et un rapport par semaine', () => {
    const world = makeWorld(NOW, 120, DAY / 4); // 30 jours de commandes
    const { requests, responses, cursor } = sync(world, null, NOW);
    const api = apiOnly(requests);
    expect(api.filter((r) => r.path === '/orders')).toHaveLength(3);
    expect(api.filter((r) => r.path.endsWith('/items'))).toHaveLength(120);
    expect(api.filter((r) => r.path === '/shows').map((r) => r.query.status)).toEqual([
      'ended',
      'live',
      'stopped',
    ]);
    // Chiffres des lives terminés ou interrompus, jamais d'un live en cours.
    expect(api.filter((r) => r.path.startsWith('/analytics/')).map((r) => r.path)).toEqual([
      '/analytics/shows/s1',
      '/analytics/shows/s3',
    ]);
    // Semaines depuis le jour de la plus ancienne commande : 5 fenêtres pour 30 jours.
    const posts = api.filter((r) => r.method === 'POST');
    expect(posts).toHaveLength(5);
    expect(posts[0]?.body).toEqual({
      report_parameters: {
        report_type: 'seller_financial_report',
        start_date: '2026-11-07T00:00:00.000Z',
        end_date: '2026-11-14T00:00:00.000Z',
      },
    });
    // Rapport en cours : interrogé toutes les 5 s jusqu'à « completed », puis téléchargé sans la clé.
    expect(api.filter((r) => r.path === '/reports/r1').every((r) => r.delayMs === 5_000)).toBe(
      true,
    );
    expect(requests.filter((r) => r.kind === 'file')).toHaveLength(5);

    const imp = whatnotAdapter.api?.map(responses, ctx);
    expect(new Set(imp?.orderLines.map((l) => l.orderId)).size).toBe(120);
    expect(Object.keys((cursor as WhatnotCursor).orderVersions)).toHaveLength(120);
    expect((cursor as WhatnotCursor).finalizedShows).toEqual(['s1', 's3']);
    expect((cursor as WhatnotCursor).pendingReportWindows).toEqual([]);
    expect((cursor as WhatnotCursor).lastReportAt).toBe(NOW.toISOString());
  });

  it('chaque requête est une route autorisée ; seule écriture : POST /reports', () => {
    const { requests } = sync(makeWorld(NOW, 60, DAY), null, NOW);
    for (const r of apiOnly(requests)) expect(route(r.method, r.path)).not.toBeNull();
    expect(
      new Set(
        apiOnly(requests)
          .filter((r) => r.method !== 'GET')
          .map((r) => r.path),
      ),
    ).toEqual(new Set(['/reports']));
    expect(ALLOWED_ROUTES.filter((r) => r.method !== 'GET')).toEqual([
      { method: 'POST', template: '/reports' },
    ]);
  });

  it('ensuite : 30 jours relus, lignes des seules commandes modifiées, rapport une fois par jour', () => {
    const world = makeWorld(NOW, 200, DAY / 2); // 100 jours, 4 pages
    const first = sync(world, null, NOW);
    const later = new Date(NOW.getTime() + 3_600_000);
    world.orders.unshift({
      id: 'new',
      created_at: later.toISOString(),
      updated_at: later.toISOString(),
      show_id: null,
    });
    const changed = world.orders[10];
    if (changed) changed.updated_at = later.toISOString();

    const second = sync(world, first.cursor, later);
    const api = apiOnly(second.requests);
    // Page 1 (25 jours), page 2 (franchit 30 jours) ; page 2 n'est pas entièrement plus vieille : page 3 lue,
    // entièrement plus vieille que 30 jours → arrêt. Jamais la page 4.
    expect(api.filter((r) => r.path === '/orders').map((r) => r.query.cursor ?? '0')).toEqual([
      '0',
      '50',
      '100',
    ]);
    expect(
      api
        .filter((r) => r.path.endsWith('/items'))
        .map((r) => r.path)
        .sort(),
    ).toEqual(['/orders/new/items', `/orders/${changed?.id ?? ''}/items`].sort());
    // Lives définitifs : plus de chiffres redemandés ; rapport déjà reçu il y a une heure : rien.
    expect(api.filter((r) => r.path.startsWith('/analytics/'))).toEqual([]);
    expect(api.filter((r) => r.method === 'POST')).toEqual([]);

    const nextDay = new Date(NOW.getTime() + 25 * 3_600_000);
    const third = sync(world, second.cursor, nextDay);
    const posts = apiOnly(third.requests).filter((r) => r.method === 'POST');
    expect(posts.map((r) => r.body)).toEqual([
      {
        report_parameters: {
          report_type: 'seller_financial_report',
          start_date: new Date(nextDay.getTime() - 8 * DAY).toISOString(),
          end_date: nextDay.toISOString(),
        },
      },
    ]);
  });

  it('rapport trop long (2 minutes) : abandonné, redemandé à la synchronisation suivante', () => {
    const world = makeWorld(NOW, 10, DAY);
    world.reportStatuses = ['pending'];
    const first = sync(world, null, NOW);
    const polls = apiOnly(first.requests).filter((r) => r.path === '/reports/r1');
    // Deux fenêtres (10 jours), 24 interrogations chacune.
    expect(polls).toHaveLength(2 * SYNC.reportMaxPolls);
    expect(first.requests.filter((r) => r.kind === 'file')).toEqual([]);
    const pending = (first.cursor as WhatnotCursor).pendingReportWindows;
    expect(pending).toHaveLength(2);
    expect((first.cursor as WhatnotCursor).lastReportAt).toBeNull();
    // Les commandes et les lives, eux, sont bien là.
    expect(whatnotAdapter.api?.map(first.responses, ctx).meta.warnings.map((w) => w.code)).toEqual([
      'report_not_ready',
    ]);

    world.reportStatuses = ['completed'];
    const later = new Date(NOW.getTime() + 3_600_000);
    const second = sync(world, first.cursor, later);
    const bodies = apiOnly(second.requests)
      .filter((r) => r.method === 'POST')
      .map((r) => r.body as { report_parameters: { start_date: string } });
    expect(bodies.map((b) => b.report_parameters.start_date)).toEqual([
      ...pending.map((w) => w.start),
      new Date(later.getTime() - 8 * DAY).toISOString(),
    ]);
    expect((second.cursor as WhatnotCursor).pendingReportWindows).toEqual([]);
  });

  it('chiffres d’un live pas encore calculés : redemandés à la synchronisation suivante', () => {
    const world = makeWorld(NOW, 5, DAY);
    world.analyticsStatus = 'PENDING';
    const first = sync(world, null, NOW);
    expect((first.cursor as WhatnotCursor).finalizedShows).toEqual([]);
    const second = sync(world, first.cursor, new Date(NOW.getTime() + 3_600_000));
    expect(apiOnly(second.requests).filter((r) => r.path.startsWith('/analytics/'))).toHaveLength(
      2,
    );
  });

  it('une réponse en erreur arrête la branche, sans boucler', () => {
    const responses: ApiResponse[] = [
      {
        request: { kind: 'api', id: 'me', method: 'GET', path: '/users/me', query: {} },
        status: 401,
        body: null,
        receivedAt: NOW,
      },
    ];
    expect(plan(null, responses, NOW)).toEqual([]);
  });

  it('curseur illisible : on repart d’une première synchronisation', () => {
    expect(plan({ version: 99 }, [], NOW)).toEqual(plan(null, [], NOW));
  });

  it('un identifiant ne sort jamais de son segment de chemin', () => {
    expect(route('GET', '/orders/../users/me/items')).toBeNull();
    expect(route('GET', '/orders/a%2F..%2Fb/items')).toBe('/orders/{order_id}/items');
    expect(route('GET', '/reports')).toBeNull();
    expect(route('DELETE' as 'GET', '/orders')).toBeNull();
  });
});

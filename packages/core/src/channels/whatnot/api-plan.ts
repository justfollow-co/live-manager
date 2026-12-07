import { z } from 'zod';
import type { ApiRequest, ApiResponse, SyncCursor } from '../types';
import {
  PageResponseOrderSchema,
  PageResponseShowSchema,
  ReportSchema,
  ShowAnalyticsSchema,
} from './api-schemas.gen';
import { SYNC } from './constants';
import { pathFor } from './routes';

/**
 * Synchronisation d'une connexion Whatnot (docs/02c §4), planifiée ici et exécutée par les services.
 * `plan` est rappelé avec toutes les réponses déjà reçues et rend les requêtes qui manquent encore : la
 * pagination, les lignes des commandes, les chiffres des lives et l'interrogation des rapports se déroulent
 * ainsi pas à pas, sans état caché. Chaque requête a une clé stable (`id`).
 */

const windowSchema = z.object({ start: z.string(), end: z.string() });
export type ReportWindow = z.infer<typeof windowSchema>;

export const whatnotCursorSchema = z.object({
  version: z.literal(1),
  /** Fin de la dernière synchronisation réussie. */
  syncedAt: z.string(),
  /** Commandes lues à la dernière synchronisation : `id → updated_at` (lignes à relire si elle a changé). */
  orderVersions: z.record(z.string(), z.string()),
  /** Lives dont les chiffres sont définitifs (`GENERATED`, `WILL_NOT_BE_CALCULATED`). */
  finalizedShows: z.array(z.string()),
  /** Dernier rapport financier reçu. */
  lastReportAt: z.string().nullable(),
  /** Fenêtres de rapport demandées mais pas reçues : redemandées à la synchronisation suivante. */
  pendingReportWindows: z.array(windowSchema),
});
export type WhatnotCursor = z.infer<typeof whatnotCursorSchema>;

/** Curseur lisible, sinon `null` : on repart d'une première synchronisation (jamais d'erreur). */
export function readCursor(cursor: SyncCursor | null): WhatnotCursor | null {
  const parsed = whatnotCursorSchema.safeParse(cursor);
  return parsed.success ? parsed.data : null;
}

const ok = (r: ApiResponse | undefined): r is ApiResponse =>
  r !== undefined && r.status >= 200 && r.status < 300;

type ApiCall = Extract<ApiRequest, { kind: 'api' }>;

function get(id: string, path: string, query: Record<string, string> = {}): ApiCall {
  return { kind: 'api', id, method: 'GET', path, query };
}

function pageQuery(cursor: string | null): Record<string, string> {
  return cursor === null
    ? { limit: String(SYNC.pageSize) }
    : { limit: String(SYNC.pageSize), cursor };
}

/** Début de journée UTC. */
function floorDay(t: number): number {
  return t - (((t % 86_400_000) + 86_400_000) % 86_400_000);
}

/** Fenêtres d'une semaine depuis la plus ancienne commande (première synchronisation). */
export function firstSyncWindows(oldestOrderAt: number, now: Date): ReportWindow[] {
  const out: ReportWindow[] = [];
  for (
    let start = floorDay(oldestOrderAt);
    start < now.getTime();
    start += SYNC.firstReportWindowMs
  ) {
    const end = Math.min(start + SYNC.firstReportWindowMs, now.getTime());
    out.push({ start: new Date(start).toISOString(), end: new Date(end).toISOString() });
  }
  return out;
}

/** Fenêtres à demander : celles restées en souffrance, et la fenêtre glissante de 8 jours une fois par jour. */
export function reportWindows(
  cursor: WhatnotCursor | null,
  oldestOrderAt: number | null,
  now: Date,
): ReportWindow[] {
  if (cursor === null) return oldestOrderAt === null ? [] : firstSyncWindows(oldestOrderAt, now);
  const out = [...cursor.pendingReportWindows];
  const last = cursor.lastReportAt === null ? null : Date.parse(cursor.lastReportAt);
  if (last === null || now.getTime() - last >= SYNC.reportEveryMs) {
    out.push({
      start: new Date(now.getTime() - SYNC.rollingReportWindowMs).toISOString(),
      end: now.toISOString(),
    });
  }
  return out;
}

const reportKey = (w: ReportWindow) => `report:${w.start}/${w.end}`;

/** Requêtes d'un rapport : demande, interrogations espacées de 5 s (2 minutes au plus), téléchargement. */
function planReport(w: ReportWindow, answered: ReadonlyMap<string, ApiResponse>): ApiRequest[] {
  const key = reportKey(w);
  const create: ApiRequest = {
    kind: 'api',
    id: `${key}:create`,
    method: 'POST',
    path: '/reports',
    query: {},
    body: {
      report_parameters: {
        report_type: 'seller_financial_report',
        start_date: w.start,
        end_date: w.end,
      },
    },
  };
  const created = answered.get(create.id);
  if (!created) return [create];
  if (!ok(created)) return [];
  let report = ReportSchema.parse(created.body);
  for (let n = 1; n <= SYNC.reportMaxPolls; n++) {
    if (report.status === 'completed') {
      return report.report_url ? [{ kind: 'file', id: `${key}:file`, url: report.report_url }] : [];
    }
    if (report.status === 'failed' || report.status === 'cancelled') return [];
    const poll: ApiCall = {
      ...get(`${key}:poll:${n}`, pathFor('/reports/{report_id}', { report_id: report.id })),
      delayMs: SYNC.reportPollMs,
    };
    const polled = answered.get(poll.id);
    if (!polled) return [poll];
    if (!ok(polled)) return [];
    report = ReportSchema.parse(polled.body);
  }
  // Trop long : la fenêtre reste en souffrance et sera redemandée (curseur).
  return report.status === 'completed' && report.report_url
    ? [{ kind: 'file', id: `${key}:file`, url: report.report_url }]
    : [];
}

/** Pages d'une liste paginée, de la plus récente à la plus ancienne. */
function* pages(
  prefix: string,
  path: string,
  extra: Record<string, string>,
  answered: ReadonlyMap<string, ApiResponse>,
): Generator<{ request: ApiRequest; response: ApiResponse | undefined }> {
  let cursor: string | null = null;
  for (let n = 1; ; n++) {
    const request = get(`${prefix}:${n}`, path, { ...extra, ...pageQuery(cursor) });
    const response = answered.get(request.id);
    yield { request, response };
    if (!ok(response)) return;
    const next = z.object({ next_cursor: z.string().nullable() }).parse(response.body).next_cursor;
    if (next === null) return;
    cursor = next;
  }
}

/** Commande déjà lue, sans changement depuis (sans date de mise à jour : toujours relue). */
function unchanged(
  cursor: WhatnotCursor | null,
  o: { id: string; updated_at: string | null },
): boolean {
  return o.updated_at !== null && cursor?.orderVersions[o.id] === o.updated_at;
}

export interface PlanState {
  /** Requêtes encore à faire. */
  requests: ApiRequest[];
  /** Toutes les pages de commandes voulues sont lues. */
  ordersDone: boolean;
  oldestOrderAt: number | null;
  windows: ReportWindow[];
}

export function planState(
  cursorIn: SyncCursor | null,
  responses: readonly ApiResponse[],
  now: Date,
): PlanState {
  const cursor = readCursor(cursorIn);
  const answered = new Map(responses.map((r) => [r.request.id, r]));
  const out: ApiRequest[] = [];
  const want = (r: ApiRequest) => {
    if (!answered.has(r.id)) out.push(r);
  };

  // La clé d'abord : rien d'autre tant qu'elle n'est pas vérifiée.
  const me = get('me', '/users/me');
  want(me);
  if (!ok(answered.get(me.id))) {
    return { requests: out, ordersDone: false, oldestOrderAt: null, windows: [] };
  }

  // Commandes, plus récentes d'abord. Ensuite : on s'arrête à la première page entièrement plus vieille que
  // 30 jours (ou que la synchronisation précédente, si elle date de plus de 30 jours) — docs/02c §4.
  const stopBefore =
    cursor === null
      ? null
      : Math.min(now.getTime() - SYNC.rereadOrdersMs, Date.parse(cursor.syncedAt) - 86_400_000);
  let ordersDone = false;
  let oldestOrderAt: number | null = null;
  for (const { request, response } of pages('orders', '/orders', {}, answered)) {
    if (!response) {
      want(request);
      break;
    }
    if (!ok(response)) break;
    const page = PageResponseOrderSchema.parse(response.body);
    for (const o of page.data) {
      if (o.created_at !== null) {
        const t = Date.parse(o.created_at);
        oldestOrderAt = oldestOrderAt === null ? t : Math.min(oldestOrderAt, t);
      }
      // Lignes : commande nouvelle ou modifiée seulement.
      if (unchanged(cursor, o)) continue;
      for (const item of pages(
        `items:${o.id}`,
        pathFor('/orders/{order_id}/items', { order_id: o.id }),
        {},
        answered,
      )) {
        if (!item.response) want(item.request);
      }
    }
    if (page.next_cursor === null) ordersDone = true;
    else if (
      stopBefore !== null &&
      page.data.length > 0 &&
      page.data.every((o) => o.created_at !== null && Date.parse(o.created_at) < stopBefore)
    ) {
      ordersDone = true;
    }
    if (ordersDone) break;
  }

  // Lives terminés, en cours, interrompus (le défaut de l'API est `scheduled`), puis leurs chiffres.
  const finalized = new Set(cursor?.finalizedShows ?? []);
  for (const status of SYNC.showStatuses) {
    for (const { request, response } of pages(`shows:${status}`, '/shows', { status }, answered)) {
      if (!response) {
        want(request);
        break;
      }
      if (!ok(response)) break;
      const page = PageResponseShowSchema.parse(response.body);
      for (const show of page.data) {
        if (show.status === 'live' || finalized.has(show.id)) continue;
        want(
          get(`analytics:${show.id}`, pathFor('/analytics/shows/{show_id}', { show_id: show.id })),
        );
      }
      // Ensuite : une page dont tous les lives sont définitifs suffit.
      if (cursor !== null && page.data.every((s) => finalized.has(s.id))) break;
    }
  }

  // Rapports financiers : il faut connaître la plus ancienne commande (première synchronisation).
  const windows = ordersDone ? reportWindows(cursor, oldestOrderAt, now) : [];
  for (const w of windows) for (const r of planReport(w, answered)) want(r);

  return { requests: out, ordersDone, oldestOrderAt, windows };
}

export function plan(
  cursor: SyncCursor | null,
  responses: readonly ApiResponse[],
  now: Date,
): ApiRequest[] {
  return planState(cursor, responses, now).requests;
}

/** Curseur après une synchronisation menée jusqu'au bout. */
export function nextCursor(
  responses: readonly ApiResponse[],
  previous: SyncCursor | null,
  now: Date,
): WhatnotCursor {
  const prev = readCursor(previous);
  const state = planState(previous, responses, now);
  const answered = new Map(responses.map((r) => [r.request.id, r]));

  const orderVersions: Record<string, string> = {};
  const finalizedShows = new Set(prev?.finalizedShows ?? []);
  for (const r of responses) {
    if (!ok(r) || r.request.kind !== 'api' || r.request.method !== 'GET') continue;
    if (r.request.id.startsWith('orders:')) {
      for (const o of PageResponseOrderSchema.parse(r.body).data) {
        // Version retenue seulement si les lignes sont lues (ou n'avaient pas à l'être).
        if (o.updated_at !== null && (unchanged(prev, o) || ok(answered.get(`items:${o.id}:1`)))) {
          orderVersions[o.id] = o.updated_at;
        }
      }
    } else if (r.request.id.startsWith('analytics:')) {
      const a = ShowAnalyticsSchema.parse(r.body);
      if (
        a.calculation_status === 'GENERATED' ||
        a.calculation_status === 'WILL_NOT_BE_CALCULATED'
      ) {
        finalizedShows.add(a.show_id);
      }
    }
  }
  const received = (w: ReportWindow) => ok(answered.get(`${reportKey(w)}:file`));
  const pendingReportWindows = state.windows.filter((w) => !received(w));
  const anyReceived = state.windows.some(received);
  return {
    version: 1,
    syncedAt: now.toISOString(),
    orderVersions,
    finalizedShows: [...finalizedShows].sort(),
    lastReportAt: anyReceived ? now.toISOString() : (prev?.lastReportAt ?? null),
    pendingReportWindows,
  };
}

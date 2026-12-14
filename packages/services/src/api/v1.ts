/**
 * API /api/v1 (docs/04 §7) : mince enveloppe autour des services, indépendante de Next (testée sans lui).
 * - Session uniquement à l'étape 4 (cookie de Better Auth) ; l'accès par clé d'API viendra plus tard.
 * - Toute route qui modifie exige l'origine de l'application (Origin, à défaut Referer), sinon 403.
 * - Erreurs normalisées : `{ "error": { "code": "...", "message": "..." } }`, sans détail interne ; une erreur
 *   inattendue est journalisée nettoyée et répond 500.
 * - Ce que les écrans font, l'API le fait (CLAUDE.md, règle 10) : compte, démarrage, écran de choix, réglages.
 */
import { getSessionUser, type SessionUser } from '../auth/account';
import type { Deps } from '../context';
import { ServiceError, isServiceError } from '../errors';
import { fr } from '../messages/fr';
import { decideWorkspaceReview, getAccountState } from '../workspace/review';
import {
  answerChannels,
  answerVat,
  createWorkspace,
  getWorkspace,
  listChannels,
  parseInput,
  putChannel,
  updateWorkspace,
} from '../workspace/workspace';
import { z } from 'zod';

export const API_V1_BASE = '/api/v1';

type Handler = (ctx: {
  deps: Deps;
  actor: SessionUser;
  body: unknown;
  params: string[];
}) => Promise<unknown>;

type Route = { method: string; pattern: RegExp; handler: Handler; status?: number };

const ReviewInput = z.object({ decision: z.enum(['keep', 'restart']) }).strict();

/** Liste fermée des routes. Un paramètre = un groupe de l'expression. */
export const API_V1_ROUTES: Route[] = [
  {
    method: 'GET',
    pattern: /^\/account$/,
    handler: async ({ deps, actor }) => ({
      email: actor.email,
      emailVerified: actor.emailVerified,
      state: await getAccountState(deps, actor),
    }),
  },
  {
    method: 'POST',
    pattern: /^\/workspace$/,
    status: 201,
    handler: ({ deps, actor, body }) => createWorkspace(deps, actor, body),
  },
  {
    method: 'GET',
    pattern: /^\/workspace$/,
    handler: ({ deps, actor }) => getWorkspace(deps, actor),
  },
  {
    method: 'PATCH',
    pattern: /^\/workspace$/,
    handler: ({ deps, actor, body }) => updateWorkspace(deps, actor, body),
  },
  {
    method: 'POST',
    pattern: /^\/workspace\/review$/,
    handler: ({ deps, actor, body }) =>
      decideWorkspaceReview(deps, actor, parseInput(ReviewInput, body).decision),
  },
  {
    method: 'POST',
    pattern: /^\/onboarding\/channels$/,
    handler: ({ deps, actor, body }) => answerChannels(deps, actor, body),
  },
  {
    method: 'POST',
    pattern: /^\/onboarding\/vat$/,
    handler: ({ deps, actor, body }) => answerVat(deps, actor, body),
  },
  {
    method: 'GET',
    pattern: /^\/channels$/,
    handler: ({ deps, actor }) => listChannels(deps, actor),
  },
  {
    method: 'PUT',
    pattern: /^\/channels\/([a-z][a-z0-9_]{1,31})$/,
    handler: ({ deps, actor, body, params }) => putChannel(deps, actor, params[0] ?? '', body),
  },
];

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const json = (status: number, payload: unknown) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

const errorResponse = (error: ServiceError) =>
  json(error.status, { error: { code: error.code, message: error.message } });

/** L'origine de la requête est-elle celle de l'application ? (Origin, à défaut Referer) */
export function sameOrigin(request: Request, appUrl: string): boolean {
  const expected = new URL(appUrl).origin;
  const origin = request.headers.get('origin');
  if (origin) return origin === expected;
  const referer = request.headers.get('referer');
  if (!referer) return false;
  try {
    return new URL(referer).origin === expected;
  } catch {
    return false;
  }
}

export async function handleApiV1(deps: Deps, request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(`${API_V1_BASE}/`))
    return errorResponse(new ServiceError('not_found'));
  const path = url.pathname.slice(API_V1_BASE.length);
  const candidates = API_V1_ROUTES.filter((r) => r.pattern.test(path));
  const route = candidates.find((r) => r.method === request.method);
  if (!route) {
    if (candidates.length === 0) return errorResponse(new ServiceError('not_found'));
    return json(405, { error: { code: 'method_not_allowed', message: fr.errors.not_found } });
  }
  if (MUTATING.has(request.method) && !sameOrigin(request, deps.env.APP_URL)) {
    return errorResponse(new ServiceError('forbidden_origin'));
  }
  try {
    const actor = await getSessionUser(deps.auth, request.headers);
    if (!actor) throw new ServiceError('unauthenticated');
    let body: unknown = undefined;
    if (MUTATING.has(request.method)) {
      try {
        body = await request.json();
      } catch {
        throw new ServiceError('invalid_input');
      }
    }
    const params = route.pattern.exec(path)?.slice(1) ?? [];
    const result = await route.handler({ deps, actor, body, params });
    return json(route.status ?? 200, result);
  } catch (error) {
    if (isServiceError(error)) return errorResponse(error);
    deps.logger.error('api.v1', error);
    return json(500, { error: { code: 'internal', message: fr.errors.internal } });
  }
}

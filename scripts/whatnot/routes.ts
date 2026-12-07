/**
 * Les seules routes Whatnot que le dépôt a le droit d'appeler (docs/02c §2, CLAUDE.md règle 13).
 * La seule écriture est `POST /reports` : elle demande un rapport, elle ne modifie rien chez le vendeur.
 * Toute requête passe par `assertAllowed` avant de partir.
 */

export const WHATNOT_API_BASE = 'https://api.whatnot.com/seller-api/rest/v2';
export const WHATNOT_API_ORIGIN = new URL(WHATNOT_API_BASE).origin;

export type HttpMethod = 'GET' | 'POST';

export interface AllowedRoute {
  method: HttpMethod;
  /** Gabarit de l'OpenAPI, paramètres entre accolades. */
  template: string;
}

export const ALLOWED_ROUTES: readonly AllowedRoute[] = [
  { method: 'GET', template: '/users/me' },
  { method: 'GET', template: '/orders' },
  { method: 'GET', template: '/orders/{order_id}/items' },
  { method: 'GET', template: '/shows' },
  { method: 'GET', template: '/analytics/shows/{show_id}' },
  { method: 'POST', template: '/reports' },
  { method: 'GET', template: '/reports/{report_id}' },
  { method: 'GET', template: '/products' },
  { method: 'GET', template: '/products/{product_id}/variants' },
];

/** Un paramètre de chemin : un seul segment, sans point seul ni double point (pas de remontée). */
const PARAM = /^[A-Za-z0-9_\-=%.~]+$/;

function matches(template: string, path: string): boolean {
  const t = template.split('/');
  const p = path.split('/');
  if (t.length !== p.length) return false;
  return t.every((segment, i) => {
    const actual = p[i] ?? '';
    if (segment.startsWith('{') && segment.endsWith('}')) {
      return PARAM.test(actual) && actual !== '.' && actual !== '..';
    }
    return segment === actual;
  });
}

/** La route autorisée correspondant à une requête, ou `null`. `path` : chemin seul, sans requête ni hôte. */
export function allowedRoute(method: string, path: string): AllowedRoute | null {
  if (!path.startsWith('/') || path.includes('?') || path.includes('#')) return null;
  return ALLOWED_ROUTES.find((r) => r.method === method && matches(r.template, path)) ?? null;
}

export class ForbiddenRouteError extends Error {
  constructor(method: string, path: string) {
    super(`Route Whatnot interdite (docs/02c §2) : ${method} ${path}`);
    this.name = 'ForbiddenRouteError';
  }
}

export function assertAllowed(method: string, path: string): AllowedRoute {
  const route = allowedRoute(method, path);
  if (!route) throw new ForbiddenRouteError(method, path);
  return route;
}

/** Construit un chemin depuis un gabarit autorisé ; les paramètres sont encodés. */
export function pathFor(template: string, params: Readonly<Record<string, string>> = {}): string {
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`Paramètre manquant : ${name}`);
    return encodeURIComponent(value);
  });
}

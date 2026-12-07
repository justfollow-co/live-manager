import type { ApiRoute } from '../types';
import { ALLOWED_ROUTES } from './constants';

/** Un segment de chemin : identifiant encodé, jamais `.` ni `..` ni `/`. */
const SEGMENT = '[^/?#]+';

function matcher(template: string): RegExp {
  const pattern = template
    .split('/')
    .map((part) => (/^\{[a-z_]+\}$/.test(part) ? SEGMENT : part))
    .join('/');
  return new RegExp(`^${pattern}$`);
}

const MATCHERS = ALLOWED_ROUTES.map((r) => ({ route: r, re: matcher(r.template) }));

/** Gabarit de la route autorisée qui correspond, sinon `null` (route refusée). */
export function route(method: ApiRoute['method'], path: string): string | null {
  const segments = path.split('/');
  if (segments.some((s) => s === '.' || s === '..')) return null;
  return MATCHERS.find((m) => m.route.method === method && m.re.test(path))?.route.template ?? null;
}

/** Chemin d'une route autorisée, paramètres encodés. */
export function pathFor(template: string, params: Readonly<Record<string, string>> = {}): string {
  return template.replace(/\{([a-z_]+)\}/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`Paramètre manquant : ${name}`);
    return encodeURIComponent(value);
  });
}

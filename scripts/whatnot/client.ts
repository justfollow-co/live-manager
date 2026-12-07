import { assertAllowed, WHATNOT_API_BASE, WHATNOT_API_ORIGIN } from './routes';
import type { HttpMethod } from './routes';

/**
 * Le seul accès réseau du dépôt vers Whatnot. La clé ne sert qu'à l'en-tête `Authorization` des requêtes vers
 * l'API ; elle n'est jamais affichée, jamais écrite, jamais envoyée à un autre hôte (le CSV du rapport se
 * télécharge sans elle). Débit : 4 requêtes par seconde au plus ; 429 → attendre `Retry-After`.
 */

export interface ClientDeps {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  log: (message: string) => void;
}

export interface ClientOptions {
  requestsPerSecond: number;
  /** Nouvelles tentatives sur 429 et 5xx. */
  maxRetries: number;
}

export interface ApiResponse {
  status: number;
  body: unknown;
  /** En-têtes utiles au constat (jamais ceux de la requête). */
  headers: { location: string | null; retryAfter: string | null };
}

export class WhatnotAuthError extends Error {
  constructor() {
    super(
      'Whatnot refuse la clé (401) : elle est fausse, expirée ou supprimée. Crée une nouvelle clé et relance.',
    );
    this.name = 'WhatnotAuthError';
  }
}

/** Retire la clé d'un texte : défense en profondeur pour tout message affiché. */
export function redact(text: string, key: string): string {
  return key.length >= 8 ? text.split(key).join('[clé masquée]') : text;
}

/** Délai d'attente d'un 429, en millisecondes : `Retry-After` en secondes ou en date HTTP ; 5 s par défaut. */
export function retryAfterMs(header: string | null, now: number): number {
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
    const at = Date.parse(header);
    if (Number.isFinite(at)) return Math.max(0, at - now);
  }
  return 5_000;
}

export interface WhatnotClient {
  request(
    method: HttpMethod,
    path: string,
    options?: { query?: Readonly<Record<string, string>>; body?: unknown },
  ): Promise<ApiResponse>;
  /** Télécharge le CSV d'un rapport terminé, sans la clé. */
  download(url: string): Promise<string>;
  readonly requests: number;
}

export function createClient(
  key: string,
  deps: ClientDeps,
  options: ClientOptions = { requestsPerSecond: 4, maxRetries: 5 },
): WhatnotClient {
  const interval = 1000 / options.requestsPerSecond;
  let last = Number.NEGATIVE_INFINITY;
  let count = 0;

  async function throttled(url: string, init: RequestInit): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const wait = last + interval - deps.now();
      if (wait > 0) await deps.sleep(wait);
      last = deps.now();
      count += 1;
      let response: Response;
      try {
        response = await deps.fetch(url, init);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        throw new Error(`Réseau : ${redact(message, key)}`);
      }
      if (attempt < options.maxRetries && response.status === 429) {
        const ms = retryAfterMs(response.headers.get('retry-after'), deps.now());
        deps.log(`Débit dépassé : pause de ${Math.ceil(ms / 1000)} s.`);
        await deps.sleep(ms);
        continue;
      }
      if (attempt < options.maxRetries && response.status >= 500) {
        const ms = 1000 * 2 ** attempt;
        deps.log(`Whatnot indisponible (${response.status}) : nouvel essai dans ${ms / 1000} s.`);
        await deps.sleep(ms);
        continue;
      }
      return response;
    }
  }

  return {
    get requests() {
      return count;
    },

    async request(method, path, opts = {}) {
      assertAllowed(method, path);
      const url = new URL(WHATNOT_API_BASE + path);
      if (url.origin !== WHATNOT_API_ORIGIN) throw new Error('Hôte inattendu.');
      for (const [name, value] of Object.entries(opts.query ?? {}))
        url.searchParams.set(name, value);
      const headers: Record<string, string> = {
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      };
      if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await throttled(url.toString(), {
        method,
        headers,
        body: opts.body === undefined ? null : JSON.stringify(opts.body),
        redirect: 'error',
      });
      if (response.status === 401) throw new WhatnotAuthError();
      const text = await response.text();
      let body: unknown = null;
      if (text) {
        try {
          body = JSON.parse(text) as unknown;
        } catch {
          body = { unparsed_text_length: text.length };
        }
      }
      return {
        status: response.status,
        body,
        headers: {
          location: response.headers.get('location'),
          retryAfter: response.headers.get('retry-after'),
        },
      };
    },

    async download(url) {
      const target = new URL(url);
      if (target.protocol !== 'https:')
        throw new Error('Le rapport doit être téléchargé en https.');
      // Jamais d'en-tête Authorization ici : la clé ne quitte pas l'API Whatnot.
      const response = await throttled(target.toString(), { method: 'GET', redirect: 'follow' });
      if (!response.ok) throw new Error(`Téléchargement du rapport refusé (${response.status}).`);
      // Octets décodés tels quels : `text()` retirerait un éventuel BOM, qui fait partie du constat (§6 point 1).
      return new TextDecoder('utf-8', { ignoreBOM: true }).decode(await response.arrayBuffer());
    },
  };
}

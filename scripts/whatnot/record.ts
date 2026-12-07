import { Anonymizer, wholeWord } from './anonymize';
import type { Json } from './anonymize';
import { createClient, redact } from './client';
import type { ApiResponse, ClientDeps } from './client';
import { computeFindings } from './findings';
import type { RawRecording } from './findings';
import { pathFor, WHATNOT_API_BASE } from './routes';
import type { HttpMethod } from './routes';

/**
 * Enregistrement d'un échantillon de l'API Whatnot (docs/05 étape 3, docs/02c §6) : quelques pages de
 * commandes et leurs lignes, les lives, les chiffres des lives, un rapport financier d'une semaine, les fiches.
 * Tout est anonymisé en mémoire ; rien n'est écrit si une vérification finale trouve une valeur d'origine.
 *
 * Disposition (celle que rejouent les tests du moteur, fixtures/whatnot/README.md) : `manifest.json` (chaque
 * requête dans l'ordre, avec son statut et le fichier de sa réponse), un fichier par réponse rangé par route
 * (`orders/page-001.json`, `order_items/<commande>.json`…), `reports/financial.csv`, et `findings.json`.
 */

export interface RecordOptions {
  outDir: string;
  hideShowTitles: boolean;
  overwrite: boolean;
  orderPages: number;
  showPagesPerStatus: number;
  maxAnalytics: number;
  productPages: number;
  maxVariantProducts: number;
  reportEnd: Date;
  reportDays: number;
  pollEveryMs: number;
  pollMaxMs: number;
}

export const DEFAULT_OPTIONS: Omit<RecordOptions, 'outDir' | 'reportEnd'> = {
  hideShowTitles: false,
  overwrite: false,
  orderPages: 2,
  showPagesPerStatus: 1,
  maxAnalytics: 10,
  productPages: 1,
  maxVariantProducts: 20,
  reportDays: 7,
  pollEveryMs: 5_000,
  pollMaxMs: 120_000,
};

export interface FileSystem {
  list(dir: string): Promise<string[]>;
  remove(path: string): Promise<void>;
  mkdir(dir: string): Promise<void>;
  write(path: string, content: string): Promise<void>;
}

/** Fichiers et dossiers produits par ce script : les seuls qu'il remplace avec `--overwrite`. */
export const RECORDING_FILE =
  /^(manifest\.json|findings\.json|users_me\.json|orders|order_items|shows|analytics|reports|products|variants)$/;

const SHOW_STATUSES = ['live', 'stopped', 'ended'] as const;
const PAGE = '50';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const errorCode = (body: unknown): string | null => {
  if (!isObj(body)) return null;
  const nested = isObj(body.error) ? body.error : body;
  return str(nested.code) ?? str(nested.type) ?? str(nested.error);
};

export class UnsafeOutputError extends Error {
  constructor(reason: string) {
    super(
      `Rien n'a été écrit : ${reason}. Signale-le sans copier les fichiers ni le message de la console.`,
    );
    this.name = 'UnsafeOutputError';
  }
}

export async function record(
  key: string,
  options: RecordOptions,
  deps: ClientDeps & { fs: FileSystem },
): Promise<{ files: string[]; requests: number }> {
  const existing = (await deps.fs.list(options.outDir)).filter((f) => RECORDING_FILE.test(f));
  if (existing.length && !options.overwrite) {
    throw new Error(
      `${options.outDir} contient déjà un enregistrement (${existing.length} fichiers). Relance avec --overwrite pour le remplacer.`,
    );
  }

  const client = createClient(key, deps);
  const anon = new Anonymizer({ hideShowTitles: options.hideShowTitles });
  const files: { name: string; content: string }[] = [];
  const raw: RawRecording = {
    recordedAt: new Date(deps.now()),
    user: null,
    orderPages: [],
    items: new Map(),
    shows: [],
    analytics: [],
    report: null,
    csv: null,
    products: [],
    variants: [],
    failures: [],
  };

  const manifest: Json[] = [];
  const pageNo = (n: number) => `page-${String(n).padStart(3, '0')}`;

  /** Fichier d'une réponse, rangé par route ; un nom déjà pris reçoit un suffixe. */
  function fileFor(
    template: string,
    anonParams: Readonly<Record<string, string>>,
    query: Readonly<Record<string, string>>,
    page: number,
    status: string | null,
  ): string {
    const one = (name: string) => (page > 1 ? `${name}-${pageNo(page)}` : name);
    let name: string;
    switch (template) {
      case '/users/me':
        name = 'users_me';
        break;
      case '/orders':
        name = `orders/${pageNo(page)}`;
        break;
      case '/orders/{order_id}/items':
        name = `order_items/${one(anonParams.order_id ?? 'commande')}`;
        break;
      case '/shows':
        name = `shows/${query.status ?? 'tous'}-${pageNo(page)}`;
        break;
      case '/analytics/shows/{show_id}':
        name = `analytics/${anonParams.show_id ?? 'live'}`;
        break;
      case '/reports':
        name = 'reports/create';
        break;
      case '/reports/{report_id}':
        name = `reports/${status ?? 'poll'}`;
        break;
      case '/products':
        name = `products/${pageNo(page)}`;
        break;
      default:
        name = `variants/${one(anonParams.product_id ?? 'fiche')}`;
    }
    let file = `${name}.json`;
    for (let n = 2; files.some((f) => f.name === file); n++) file = `${name}-${n}.json`;
    return file;
  }

  /**
   * Une requête autorisée, enregistrée anonymisée. `ids` : paramètres de chemin, avec le type de leur
   * pseudonyme. `transform` : anonymisation du corps d'une réponse réussie.
   */
  async function call(
    method: HttpMethod,
    template: string,
    ids: Readonly<Record<string, readonly [kind: string, value: string]>>,
    transform: (body: unknown) => Json,
    extra: { query?: Record<string, string>; body?: unknown; page?: number } = {},
    save: (response: ApiResponse) => boolean = () => true,
  ): Promise<ApiResponse> {
    const rawParams = Object.fromEntries(Object.entries(ids).map(([k, [, v]]) => [k, v]));
    const anonParams = Object.fromEntries(
      Object.entries(ids).map(([k, [kind, v]]) => [k, anon.pseudonym(kind, v) ?? '']),
    );
    const response = await client.request(method, pathFor(template, rawParams), {
      ...(extra.query ? { query: extra.query } : {}),
      ...(extra.body === undefined ? {} : { body: extra.body }),
    });
    const ok = response.status >= 200 && response.status < 300;
    if (!ok) {
      raw.failures.push({
        route: `${method} ${template}`,
        status: response.status,
        code: errorCode(response.body),
      });
      deps.log(
        `  ${method} ${template} : réponse ${response.status}${errorCode(response.body) ? ` (${errorCode(response.body) ?? ''})` : ''}.`,
      );
    }
    if (save(response)) {
      const query = extra.query
        ? Object.fromEntries(
            Object.entries(extra.query).map(([k, v]) => [
              k,
              k === 'cursor' ? (anon.pseudonym('cursor', v) ?? '') : v,
            ]),
          )
        : {};
      const status = isObj(response.body) ? str(response.body.status) : null;
      const file = fileFor(template, anonParams, extra.query ?? {}, extra.page ?? 1, status);
      manifest.push({
        method,
        path: pathFor(template, anonParams),
        query,
        ...(extra.body === undefined ? {} : { body: anon.error(extra.body) }),
        status: response.status,
        file,
      });
      const body = ok ? transform(response.body) : anon.error(response.body);
      files.push({ name: file, content: `${JSON.stringify(body, null, 2)}\n` });
    }
    return response;
  }

  /** Lecture d'une liste paginée ; renvoie les éléments bruts. */
  async function pages(
    template: string,
    ids: Readonly<Record<string, readonly [string, string]>>,
    item: (x: unknown) => Json,
    max: number,
    query: Record<string, string> = {},
    onPage?: (body: unknown) => void,
  ): Promise<unknown[]> {
    const out: unknown[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < max; page++) {
      const response = await call('GET', template, ids, (b) => anon.page(b, item), {
        query: { ...query, limit: PAGE, ...(cursor ? { cursor } : {}) },
        page: page + 1,
      });
      if (response.status !== 200 || !isObj(response.body)) break;
      onPage?.(response.body);
      if (Array.isArray(response.body.data)) out.push(...response.body.data);
      cursor = str(response.body.next_cursor);
      if (!cursor) break;
    }
    return out;
  }

  // 1. La clé, le vendeur
  deps.log('Vendeur…');
  const me = await call('GET', '/users/me', {}, (b) => anon.user(b));
  raw.user = me.body;

  // 2. Commandes et leurs lignes
  deps.log('Commandes…');
  const orders = await pages(
    '/orders',
    {},
    (x) => anon.order(x),
    options.orderPages,
    {},
    (b) => raw.orderPages.push(b),
  );
  deps.log(`  ${orders.length} commandes ; lignes de chacune…`);
  for (const o of orders) {
    const id = isObj(o) ? str(o.id) : null;
    if (!id) continue;
    const items = await pages(
      '/orders/{order_id}/items',
      { order_id: ['order', id] },
      (x) => anon.orderItem(x),
      3,
    );
    raw.items.set(id, items);
  }

  // 3. Lives et leurs chiffres
  deps.log('Lives…');
  for (const status of SHOW_STATUSES) {
    raw.shows.push(
      ...(await pages('/shows', {}, (x) => anon.show(x), options.showPagesPerStatus, { status })),
    );
  }
  const finished = raw.shows
    .filter(isObj)
    .sort((a, b) => Number(b.status === 'ended') - Number(a.status === 'ended'))
    .slice(0, options.maxAnalytics);
  deps.log(`  ${raw.shows.length} lives ; chiffres de ${finished.length}…`);
  for (const s of finished) {
    const id = str(s.id);
    if (!id) continue;
    const r = await call('GET', '/analytics/shows/{show_id}', { show_id: ['show', id] }, (b) =>
      anon.showAnalytics(b),
    );
    if (r.status === 200) raw.analytics.push(r.body);
  }

  // 4. Rapport financier d'une semaine : la seule écriture autorisée (une demande de rapport)
  const end = options.reportEnd;
  const start = new Date(end.getTime() - options.reportDays * 86_400_000);
  const window = { start: start.toISOString(), end: end.toISOString() };
  deps.log(`Rapport financier du ${window.start.slice(0, 10)} au ${window.end.slice(0, 10)}…`);
  const created = await call('POST', '/reports', {}, (b) => anon.report(b), {
    body: {
      report_parameters: {
        report_type: 'seller_financial_report',
        start_date: window.start,
        end_date: window.end,
      },
    },
  });
  const reportId = isObj(created.body) ? str(created.body.id) : null;
  if (created.status < 300 && reportId) {
    const statuses: string[] = [isObj(created.body) ? String(created.body.status) : '?'];
    let final: unknown = created.body;
    let polls = 0;
    const deadline = deps.now() + options.pollMaxMs;
    const statusOf = (body: unknown) => (isObj(body) ? String(body.status) : '?');
    while (!['completed', 'failed', 'cancelled'].includes(statuses[statuses.length - 1] ?? '')) {
      if (deps.now() >= deadline) {
        deps.log('  Rapport pas prêt après 2 minutes : il manquera à cet enregistrement.');
        break;
      }
      await deps.sleep(options.pollEveryMs);
      polls += 1;
      const previous = statuses[statuses.length - 1];
      const r = await call(
        'GET',
        '/reports/{report_id}',
        { report_id: ['report', reportId] },
        (b) => anon.report(b),
        {},
        // on garde la première interrogation et chaque changement de statut
        (response) => polls === 1 || statusOf(response.body) !== previous,
      );
      if (r.status !== 200 || !isObj(r.body)) break;
      final = r.body;
      if (statusOf(r.body) !== previous) statuses.push(statusOf(r.body));
    }
    raw.report = { window, final, polls, statuses };
    const url = isObj(final) ? str(final.report_url) : null;
    if (url) {
      deps.log('  Téléchargement du CSV (sans la clé)…');
      raw.csv = await client.download(url);
    }
  }

  // 5. Fiches et variantes
  deps.log('Fiches…');
  raw.products = await pages('/products', {}, (x) => anon.product(x), options.productPages);
  for (const p of raw.products.filter(isObj).slice(0, options.maxVariantProducts)) {
    const id = str(p.id);
    if (!id) continue;
    raw.variants.push(
      ...(await pages(
        '/products/{product_id}/variants',
        { product_id: ['product', id] },
        (x) => anon.variant(x),
        1,
      )),
    );
  }

  // 6. Constats, CSV anonymisé, et le manifeste qui relie chaque requête à sa réponse
  if (raw.csv !== null)
    files.push({ name: 'reports/financial.csv', content: anon.financialCsv(raw.csv) });
  const findings = computeFindings(raw, anon, client.requests);
  files.push({ name: 'findings.json', content: `${JSON.stringify(findings, null, 2)}\n` });
  const head: Json = {
    recorded_at: raw.recordedAt.toISOString(),
    base_url: WHATNOT_API_BASE,
    anonymized: {
      ids: true,
      usernames: true,
      seller_name_in_text: true,
      media: true,
      buyer_name: true,
      buyer_state: true,
      titles: options.hideShowTitles,
    },
    report: raw.report
      ? {
          window: raw.report.window,
          polls: raw.report.polls,
          statuses: raw.report.statuses,
          csv_downloaded: raw.csv !== null,
        }
      : null,
    request_count: client.requests,
    requests: manifest,
  };
  files.push({ name: 'manifest.json', content: `${JSON.stringify(head, null, 2)}\n` });

  // 7. Vérification finale : aucune clé, aucune valeur d'origine, aucun texte sensible connu
  checkOutputs(files, key, anon.originals(), anon.sensitiveValues());

  await deps.fs.mkdir(options.outDir);
  for (const f of existing) await deps.fs.remove(`${options.outDir}/${f}`);
  for (const f of files) await deps.fs.write(`${options.outDir}/${f.name}`, f.content);
  return { files: files.map((f) => f.name), requests: client.requests };
}

/** Lève `UnsafeOutputError` si un fichier contient la clé, un identifiant d'origine ou un texte sensible. */
export function checkOutputs(
  files: readonly { name: string; content: string }[],
  key: string,
  originals: readonly string[],
  sensitive: readonly string[],
): void {
  for (const f of files) {
    if (key && f.content.includes(key))
      throw new UnsafeOutputError(`la clé apparaît dans ${f.name}`);
    if (redact(f.content, key) !== f.content)
      throw new UnsafeOutputError(`la clé apparaît dans ${f.name}`);
    for (const o of originals) {
      if (o.length < 6) continue;
      // un numéro d'origine ne compte que seul, pas au milieu d'un nombre plus long
      const found = /^\d+$/.test(o)
        ? new RegExp(`(?<!\\d)${o}(?!\\d)`).test(f.content)
        : f.content.includes(o);
      if (found) throw new UnsafeOutputError(`un identifiant d'origine apparaît dans ${f.name}`);
    }
    for (const s of sensitive) {
      if (wholeWord(s).test(f.content))
        throw new UnsafeOutputError(`un pseudo ou un nom apparaît dans ${f.name}`);
    }
  }
}

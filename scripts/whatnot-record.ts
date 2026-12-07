/**
 * Records real, anonymised responses of the Whatnot Seller API into
 * fixtures/whatnot/api/ so the adapter tests can replay them offline.
 *
 * Run:  node scripts/whatnot-record.ts [options]      (Node >= 22.18: built-in type stripping)
 *
 * Authentication:
 *  - local run: export WHATNOT_API_KEY=wn_pat_tk_...  (sent as "Authorization: Bearer").
 *  - environment whose network proxy injects the Authorization header for
 *    api.whatnot.com: leave WHATNOT_API_KEY unset; the script sends no header.
 *    Node's fetch ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1 (Node >= 22.21).
 * The key is never printed, written or included in an error message.
 *
 * Only the routes of docs/02c §2 are callable (see ALLOWED_ROUTES); the only
 * write is POST /reports. At most 4 requests per second.
 *
 * Options:
 *   --order-pages N       pages of GET /orders (50 per page), default 4
 *   --show-pages N        pages of GET /shows per status, default 2
 *   --analytics N         max shows whose analytics are fetched, default 15
 *   --product-pages N     pages of GET /products, default 2
 *   --variants N          max products whose variants are fetched, default 40
 *   --report-end ISO      end of the financial report week (default: today 00:00 UTC)
 *   --report-days N       length of the report window, default 7
 *   --anonymize-titles    also replace live titles and descriptions
 *   --out DIR             output directory, default fixtures/whatnot/api
 */

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BASE = "https://api.whatnot.com/seller-api/rest/v2";
const MIN_INTERVAL_MS = 250; // 4 requests per second
const REPORT_POLL_MS = 5_000;
const REPORT_POLL_MAX_MS = 120_000;

// docs/02c §2 — the complete list. Anything else throws before any network call.
const ALLOWED_ROUTES: ReadonlyArray<{ method: "GET" | "POST"; pattern: RegExp }> = [
  { method: "GET", pattern: /^\/users\/me$/ },
  { method: "GET", pattern: /^\/orders$/ },
  { method: "GET", pattern: /^\/orders\/[^/]+\/items$/ },
  { method: "GET", pattern: /^\/shows$/ },
  { method: "GET", pattern: /^\/analytics\/shows\/[^/]+$/ },
  { method: "POST", pattern: /^\/reports$/ },
  { method: "GET", pattern: /^\/reports\/[^/]+$/ },
  { method: "GET", pattern: /^\/products$/ },
  { method: "GET", pattern: /^\/products\/[^/]+\/variants$/ },
];

// ---------- options ----------

type Options = {
  orderPages: number;
  showPages: number;
  analytics: number;
  productPages: number;
  variants: number;
  reportEnd: Date;
  reportDays: number;
  anonymizeTitles: boolean;
  out: string;
};

function parseOptions(argv: string[]): Options {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const o: Options = {
    orderPages: 4,
    showPages: 2,
    analytics: 15,
    productPages: 2,
    variants: 40,
    reportEnd: today,
    reportDays: 7,
    anonymizeTitles: false,
    out: "fixtures/whatnot/api",
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = (): string => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`Valeur manquante pour ${a}`);
      return v;
    };
    const int = (): number => {
      const n = Number.parseInt(next(), 10);
      if (!Number.isFinite(n) || n < 0) throw new Error(`Nombre invalide pour ${a}`);
      return n;
    };
    switch (a) {
      case "--order-pages": o.orderPages = int(); break;
      case "--show-pages": o.showPages = int(); break;
      case "--analytics": o.analytics = int(); break;
      case "--product-pages": o.productPages = int(); break;
      case "--variants": o.variants = int(); break;
      case "--report-days": o.reportDays = int(); break;
      case "--report-end": {
        const d = new Date(next());
        if (Number.isNaN(d.getTime())) throw new Error("Date invalide pour --report-end");
        o.reportEnd = d;
        break;
      }
      case "--anonymize-titles": o.anonymizeTitles = true; break;
      case "--out": o.out = next(); break;
      default: throw new Error(`Option inconnue : ${a}`);
    }
  }
  return o;
}

// ---------- secrets ----------

const apiKey = process.env.WHATNOT_API_KEY?.trim() || undefined;

/** Removes anything that looks like a Whatnot token from a string. */
function redact(s: string): string {
  let out = s.replace(/wn_(pat|access|refresh|wh)_tk_[A-Za-z0-9_\-.]+/g, "[clé masquée]");
  if (apiKey) out = out.split(apiKey).join("[clé masquée]");
  return out;
}

// ---------- pseudonymisation ----------

/**
 * One map for every identifier, whatever the file it comes from: the same raw
 * value always gets the same pseudonym, so joins across files survive
 * (Order.show_id ↔ Show.id, CSV order_id ↔ Order.id, cursor ↔ next_cursor).
 */
class Pseudonymizer {
  private readonly map = new Map<string, string>();
  private readonly counters = new Map<string, number>();
  id(raw: string | null | undefined, prefix: string): string | null {
    if (raw === null || raw === undefined || raw === "") return raw ?? null;
    const existing = this.map.get(raw);
    if (existing) return existing;
    const n = (this.counters.get(prefix) ?? 0) + 1;
    this.counters.set(prefix, n);
    const p = `${prefix}_${String(n).padStart(4, "0")}`;
    this.map.set(raw, p);
    return p;
  }
}

const P = new Pseudonymizer();

/** The seller's own names (username, display name), replaced in every free-text string. */
let sellerNames: RegExp | null = null;

function setSellerNames(names: Array<string | null>): void {
  const parts = names
    .filter((n): n is string => typeof n === "string" && n.trim().length >= 3)
    .map((n) => n.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*"));
  sellerNames = parts.length ? new RegExp(parts.join("|"), "gi") : null;
}

function scrubSeller(s: string): string {
  return sellerNames ? s.replace(sellerNames, "Boutique test") : s;
}

function deepScrub(v: Json): Json {
  if (typeof v === "string") return scrubSeller(v);
  if (Array.isArray(v)) return v.map(deepScrub);
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepScrub(x)]));
  return v;
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Obj = { [k: string]: Json };

const isObj = (v: Json | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: Json | undefined): string | null => (typeof v === "string" ? v : null);

function anonMedia(_: Json | undefined): Json {
  return null;
}

function anonUser(u: Obj): Obj {
  return { ...u, id: P.id(str(u.id), "user"), username: "vendeur_test", display_name: "Boutique test", image: anonMedia(u.image) };
}

function anonOrder(o: Obj): Obj {
  return {
    ...o,
    id: P.id(str(o.id), "order"),
    url: null,
    show_id: P.id(str(o.show_id), "show"),
    buyer: isObj(o.buyer) ? { id: P.id(str(o.buyer.id), "buyer"), username: "acheteuse", display_name: null } : null,
  };
}

function anonOrderItem(i: Obj): Obj {
  return {
    ...i,
    id: P.id(str(i.id), "item"),
    order_id: P.id(str(i.order_id), "order"),
    product_id: P.id(str(i.product_id), "product"),
    variant_id: P.id(str(i.variant_id), "variant"),
    shipment_id: P.id(str(i.shipment_id), "shipment"),
  };
}

function anonShow(s: Obj, titles: boolean): Obj {
  const id = P.id(str(s.id), "show");
  return {
    ...s,
    id,
    url: "https://example.invalid/show",
    thumbnail: anonMedia(s.thumbnail),
    title: titles ? `Live ${id}` : s.title ?? null,
    description: titles ? null : s.description ?? null,
  };
}

function anonAnalytics(a: Obj, titles: boolean): Obj {
  const id = P.id(str(a.show_id), "show");
  return {
    ...a,
    show_id: id,
    title: titles ? `Live ${id}` : a.title ?? null,
    started_by_username: a.started_by_username === null ? null : "vendeur_test",
  };
}

function anonProduct(p: Obj): Obj {
  return { ...p, id: P.id(str(p.id), "product"), url: null, media: [] };
}

function anonVariant(v: Obj): Obj {
  return { ...v, id: P.id(str(v.id), "variant"), product_id: P.id(str(v.product_id), "product"), media: [] };
}

function anonReport(r: Obj): Obj {
  return { ...r, id: P.id(str(r.id), "report"), report_url: r.report_url === null ? null : "https://example.invalid/report.csv" };
}

function anonPage(page: Obj, item: (o: Obj) => Obj): Obj {
  const data = Array.isArray(page.data) ? page.data.filter(isObj).map(item) : [];
  return { ...page, data, next_cursor: P.id(str(page.next_cursor), "cursor") };
}

// ---------- CSV (format preserved: delimiter, quoting, line endings, BOM) ----------

type Cell = { value: string; quoted: boolean };

function detectDelimiter(firstLine: string): string {
  const counts = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][0];
}

function parseCsv(text: string, delim: string): Cell[][] {
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let i = 0;
  while (i <= text.length) {
    if (i === text.length) {
      if (row.length) rows.push(row);
      break;
    }
    let value = "";
    let quoted = false;
    if (text[i] === '"') {
      quoted = true;
      i++;
      while (i < text.length) {
        if (text[i] === '"' && text[i + 1] === '"') { value += '"'; i += 2; }
        else if (text[i] === '"') { i++; break; }
        else value += text[i++];
      }
    } else {
      while (i < text.length && text[i] !== delim && text[i] !== "\n" && text[i] !== "\r") value += text[i++];
    }
    row.push({ value, quoted });
    if (text[i] === delim) { i++; continue; }
    if (text[i] === "\r") i++;
    if (text[i] === "\n") i++;
    rows.push(row);
    row = [];
    if (i === text.length) break;
  }
  return rows;
}

function serializeCsv(rows: Cell[][], delim: string, eol: string): string {
  return rows
    .map((r) => r.map((c) => (c.quoted ? `"${c.value.replace(/"/g, '""')}"` : c.value)).join(delim))
    .join(eol);
}

type CsvStats = {
  delimiter: string;
  line_ending: string;
  has_bom: boolean;
  trailing_newline: boolean;
  header: string[];
  rows: number;
};

function anonFinancialCsv(raw: string, titles: boolean): { csv: string; stats: CsvStats } {
  const hasBom = raw.startsWith("﻿");
  const text = hasBom ? raw.slice(1) : raw;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const trailing = text.endsWith("\n");
  const delim = detectDelimiter(text.split(/\r?\n/, 1)[0] ?? "");
  const rows = parseCsv(trailing ? text.replace(/\r?\n$/, "") : text, delim);
  const header = (rows[0] ?? []).map((c) => c.value);
  const col = (name: string): number => header.indexOf(name);
  const idCols: Array<[string, string]> = [
    ["seller_id", "user"], ["order_id", "order"], ["livestream_id", "show"],
    ["shipment_id", "shipment"], ["ledger_transaction_id", "ledger"],
  ];
  const blankCols = ["buyer_name", "buyer_state"];
  for (const r of rows.slice(1)) {
    for (const [name, prefix] of idCols) {
      const j = col(name);
      if (j >= 0 && r[j] && r[j].value !== "") r[j].value = P.id(r[j].value, prefix) ?? "";
    }
    // The buyer's handle can also appear in free text (e.g. "Received a tip from <handle>").
    const bn = col("buyer_name");
    const handle = bn >= 0 && r[bn] ? r[bn].value.trim() : "";
    if (handle.length >= 2) for (const c of r) c.value = c.value.split(handle).join("[pseudo]");
    for (const name of blankCols) {
      const j = col(name);
      if (j >= 0 && r[j] && r[j].value !== "") r[j].value = "anonymise";
    }
    const lt = col("livestream_title");
    if (titles && lt >= 0 && r[lt] && r[lt].value !== "") {
      const sid = col("livestream_id");
      r[lt].value = `Live ${sid >= 0 && r[sid] ? r[sid].value : ""}`.trim();
    }
    for (const c of r) c.value = scrubSeller(c.value);
    const tm = col("transaction_message");
    if (tm >= 0 && r[tm]) {
      r[tm].value = r[tm].value.replace(/\b(order|commande)\s+([A-Za-z0-9]{12,})/gi, (_m, w: string, ref: string) => `${w} ${P.id(ref, "orderref")}`);
      r[tm].value = scrubFreeText(r[tm].value);
    }
  }
  const csv = (hasBom ? "﻿" : "") + serializeCsv(rows, delim, eol) + (trailing ? eol : "");
  return {
    csv,
    stats: {
      delimiter: delim === "\t" ? "tab" : delim,
      line_ending: eol === "\r\n" ? "CRLF" : "LF",
      has_bom: hasBom,
      trailing_newline: trailing,
      header,
      rows: Math.max(0, rows.length - 1),
    },
  };
}

/** transaction_message is free text: drop e-mail addresses, @handles and long digit runs. */
function scrubFreeText(s: string): string {
  return s
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[e-mail]")
    .replace(/@[A-Za-z0-9_.]+/g, "@[pseudo]")
    .replace(/\b(from|de|par|to|à)\s+(?!\[pseudo\])[A-Za-z0-9_.\-]+$/i, "$1 [pseudo]")
    .replace(/\d{6,}/g, "[n°]");
}

// ---------- HTTP ----------

class StopError extends Error {}

let lastCall = 0;
let requestCount = 0;

async function throttle(): Promise<void> {
  const wait = lastCall + MIN_INTERVAL_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
}

function assertAllowed(method: "GET" | "POST", path: string): void {
  if (!ALLOWED_ROUTES.some((r) => r.method === method && r.pattern.test(path))) {
    throw new StopError(`Route interdite (docs/02c §2) : ${method} ${path}`);
  }
}

type ApiResult = { status: number; body: Json };

async function api(method: "GET" | "POST", path: string, query: Record<string, string> = {}, body?: Obj): Promise<ApiResult> {
  assertAllowed(method, path);
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  for (let attempt = 0; attempt < 5; attempt++) {
    await throttle();
    requestCount++;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    if (body) headers["Content-Type"] = "application/json";
    let res: Response;
    try {
      res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch (e) {
      throw new StopError(redact(`Réseau indisponible pour ${method} ${path} : ${(e as Error).message}`));
    }
    const text = await res.text();
    let parsed: Json = null;
    try { parsed = text ? (JSON.parse(text) as Json) : null; } catch { parsed = null; }
    if (res.status === 429 || res.status === 503) {
      const retry = Number.parseInt(res.headers.get("retry-after") ?? "2", 10);
      process.stderr.write(`  ${res.status} sur ${path} : nouvel essai dans ${retry} s\n`);
      await new Promise((r) => setTimeout(r, Math.max(1, retry) * 1000));
      continue;
    }
    if (res.status === 401) throw new StopError("401 : clé refusée ou expirée. Arrêt.");
    if (res.status === 403) {
      const detail = isObj(parsed) ? redact(JSON.stringify(parsed)) : "";
      throw new StopError(`403 sur ${method} ${path} : autorisation manquante. ${detail}`);
    }
    return { status: res.status, body: parsed };
  }
  throw new StopError(`Trop d'essais sur ${method} ${path}`);
}

/** Downloads the presigned CSV. Never sends our Authorization header to that host. */
async function download(url: string): Promise<string> {
  const u = new URL(url);
  if (u.protocol !== "https:") throw new StopError("Adresse du rapport non HTTPS");
  await throttle();
  const res = await fetch(u, { headers: { Accept: "text/csv" } });
  if (!res.ok) throw new StopError(`Téléchargement du rapport : HTTP ${res.status} depuis ${u.host}`);
  return await res.text();
}

// ---------- recording ----------

type ManifestEntry = { method: string; path: string; query: Record<string, string>; body?: Json; status: number; file: string };
const manifest: ManifestEntry[] = [];

function writeJson(out: string, file: string, data: Json): void {
  const full = join(out, file);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, JSON.stringify(deepScrub(data), null, 2) + "\n");
}

function record(out: string, entry: Omit<ManifestEntry, "file">, file: string, body: Json): void {
  writeJson(out, file, body);
  manifest.push({ ...entry, file });
}

const iso = (d: Date): string => d.toISOString().replace(/\.\d{3}Z$/, ".000Z");

async function main(): Promise<void> {
  const o = parseOptions(process.argv.slice(2));
  process.stdout.write(apiKey
    ? "Clé lue dans WHATNOT_API_KEY (jamais affichée).\n"
    : "WHATNOT_API_KEY absente : l'en-tête d'authentification doit être ajouté par le proxy réseau.\n");

  rmSync(o.out, { recursive: true, force: true });
  mkdirSync(o.out, { recursive: true });

  // 1. users/me
  const me = await api("GET", "/users/me");
  if (me.status !== 200 || !isObj(me.body)) throw new StopError(`GET /users/me : HTTP ${me.status}`);
  setSellerNames([str(me.body.username), str(me.body.display_name)]);
  record(o.out, { method: "GET", path: "/users/me", query: {}, status: me.status }, "users_me.json", anonUser(me.body));
  process.stdout.write(`users/me OK (devise ${str(me.body.seller_currency)}, pays ${str(me.body.country_code)})\n`);

  // 2. orders
  const orderIds: string[] = [];
  let cursor: string | null = null;
  for (let page = 1; page <= o.orderPages; page++) {
    const q: Record<string, string> = { limit: "50" };
    if (cursor) q.cursor = cursor;
    const r = await api("GET", "/orders", q);
    if (!isObj(r.body)) break;
    const rawData = Array.isArray(r.body.data) ? r.body.data.filter(isObj) : [];
    for (const ord of rawData) { const id = str(ord.id); if (id) orderIds.push(id); }
    const anonQuery = cursor ? { limit: "50", cursor: P.id(cursor, "cursor") ?? "" } : { limit: "50" };
    record(o.out, { method: "GET", path: "/orders", query: anonQuery, status: r.status }, `orders/page-${String(page).padStart(3, "0")}.json`, anonPage(r.body, anonOrder));
    cursor = str(r.body.next_cursor);
    if (!cursor) break;
  }
  process.stdout.write(`orders : ${orderIds.length}\n`);

  // 3. items of each order
  let itemCount = 0;
  for (const [n, id] of orderIds.entries()) {
    let c: string | null = null;
    let page = 1;
    do {
      const q: Record<string, string> = { limit: "50" };
      if (c) q.cursor = c;
      const r = await api("GET", `/orders/${encodeURIComponent(id)}/items`, q);
      if (!isObj(r.body)) break;
      itemCount += Array.isArray(r.body.data) ? r.body.data.length : 0;
      const aid = P.id(id, "order") ?? "";
      const anonQuery = c ? { limit: "50", cursor: P.id(c, "cursor") ?? "" } : { limit: "50" };
      record(o.out, { method: "GET", path: `/orders/${aid}/items`, query: anonQuery, status: r.status },
        `order_items/${aid}${page > 1 ? `-p${page}` : ""}.json`, anonPage(r.body, anonOrderItem));
      c = str(r.body.next_cursor);
      page++;
    } while (c);
    if ((n + 1) % 50 === 0) process.stdout.write(`  lignes : ${n + 1}/${orderIds.length} commandes\n`);
  }
  process.stdout.write(`order items : ${itemCount}\n`);

  // 4. shows (explicit statuses: the default is "scheduled")
  const showIds: string[] = [];
  for (const status of ["ended", "live", "stopped"]) {
    let c: string | null = null;
    for (let page = 1; page <= o.showPages; page++) {
      const q: Record<string, string> = { status, limit: "50" };
      if (c) q.cursor = c;
      const r = await api("GET", "/shows", q);
      if (!isObj(r.body)) break;
      const data = Array.isArray(r.body.data) ? r.body.data.filter(isObj) : [];
      for (const s of data) { const id = str(s.id); if (id && status === "ended") showIds.push(id); }
      const anonQuery: Record<string, string> = c ? { ...q, cursor: P.id(c, "cursor") ?? "" } : q;
      record(o.out, { method: "GET", path: "/shows", query: anonQuery, status: r.status },
        `shows/${status}-page-${String(page).padStart(3, "0")}.json`, anonPage(r.body, (s) => anonShow(s, o.anonymizeTitles)));
      c = str(r.body.next_cursor);
      if (!c) break;
    }
  }
  process.stdout.write(`shows terminés : ${showIds.length}\n`);

  // 5. analytics of ended shows
  for (const id of showIds.slice(0, o.analytics)) {
    const r = await api("GET", `/analytics/shows/${encodeURIComponent(id)}`);
    const aid = P.id(id, "show") ?? "";
    record(o.out, { method: "GET", path: `/analytics/shows/${aid}`, query: {}, status: r.status },
      `analytics/${aid}.json`, isObj(r.body) ? anonAnalytics(r.body, o.anonymizeTitles) : r.body);
  }

  // 6. products and variants
  const productIds: string[] = [];
  cursor = null;
  for (let page = 1; page <= o.productPages; page++) {
    const q: Record<string, string> = { limit: "50" };
    if (cursor) q.cursor = cursor;
    const r = await api("GET", "/products", q);
    if (!isObj(r.body)) break;
    for (const p of Array.isArray(r.body.data) ? r.body.data.filter(isObj) : []) { const id = str(p.id); if (id) productIds.push(id); }
    const anonQuery = cursor ? { limit: "50", cursor: P.id(cursor, "cursor") ?? "" } : { limit: "50" };
    record(o.out, { method: "GET", path: "/products", query: anonQuery, status: r.status },
      `products/page-${String(page).padStart(3, "0")}.json`, anonPage(r.body, anonProduct));
    cursor = str(r.body.next_cursor);
    if (!cursor) break;
  }
  for (const id of productIds.slice(0, o.variants)) {
    const r = await api("GET", `/products/${encodeURIComponent(id)}/variants`, { limit: "50" });
    const aid = P.id(id, "product") ?? "";
    record(o.out, { method: "GET", path: `/products/${aid}/variants`, query: { limit: "50" }, status: r.status },
      `variants/${aid}.json`, isObj(r.body) ? anonPage(r.body, anonVariant) : r.body);
  }
  process.stdout.write(`produits : ${productIds.length}\n`);

  // 7. financial report, one week
  const start = new Date(o.reportEnd.getTime() - o.reportDays * 86_400_000);
  const params: Obj = { report_type: "seller_financial_report", start_date: iso(start), end_date: iso(o.reportEnd) };
  const created = await api("POST", "/reports", {}, { report_parameters: params });
  if (!isObj(created.body) || !str(created.body.id)) throw new StopError(`POST /reports : HTTP ${created.status}`);
  record(o.out, { method: "POST", path: "/reports", query: {}, body: { report_parameters: params }, status: created.status },
    "reports/create.json", anonReport(created.body));
  const reportId = str(created.body.id) ?? "";
  const aReportId = P.id(reportId, "report") ?? "";
  let report: Obj = created.body;
  const t0 = Date.now();
  let polls = 0;
  // At least one GET, so the recorded completed run comes from a real response.
  while (polls === 0 || str(report.status) !== "completed") {
    if (["failed", "cancelled"].includes(str(report.status) ?? "")) throw new StopError(`Rapport ${str(report.status)}`);
    if (Date.now() - t0 > REPORT_POLL_MAX_MS) throw new StopError("Rapport toujours en préparation après 2 minutes");
    const done = str(report.status) === "completed";
    await new Promise((r) => setTimeout(r, done ? 0 : polls === 0 ? 1000 : REPORT_POLL_MS));
    const r = await api("GET", `/reports/${encodeURIComponent(reportId)}`);
    if (!isObj(r.body)) throw new StopError(`GET /reports/{id} : HTTP ${r.status}`);
    report = r.body;
    polls++;
  }
  record(o.out, { method: "GET", path: `/reports/${aReportId}`, query: {}, status: 200 }, "reports/completed.json", anonReport(report));
  const reportUrl = str(report.report_url);
  let csvStats: CsvStats | null = null;
  let urlExpiresSeconds: number | null = null;
  let reportHost: string | null = null;
  if (reportUrl) {
    const u = new URL(reportUrl);
    reportHost = u.host;
    const exp = u.searchParams.get("X-Amz-Expires");
    urlExpiresSeconds = exp ? Number.parseInt(exp, 10) : null;
    const raw = await download(reportUrl);
    const { csv, stats } = anonFinancialCsv(raw, o.anonymizeTitles);
    writeFileSync(join(o.out, "reports/financial.csv"), csv);
    csvStats = stats;
  }
  process.stdout.write(`rapport financier : ${csvStats?.rows ?? 0} lignes (${Math.round((Date.now() - t0) / 1000)} s)\n`);

  writeJson(o.out, "manifest.json", {
    recorded_at: new Date().toISOString(),
    base_url: BASE,
    anonymized: { ids: true, usernames: true, seller_name_in_text: true, media: true, buyer_name: true, buyer_state: true, titles: o.anonymizeTitles },
    report: {
      window: { start: iso(start), end: iso(o.reportEnd) },
      generation_seconds: Math.round((Date.now() - t0) / 1000),
      polls,
      download_host: reportHost,
      url_expires_seconds: urlExpiresSeconds,
      csv: csvStats,
    },
    request_count: requestCount,
    requests: manifest,
  } as unknown as Json);
  process.stdout.write(`Terminé : ${requestCount} requêtes, écrit dans ${o.out}\n`);
}

main().catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  process.stderr.write(redact(`Échec : ${msg}`) + "\n");
  process.exit(1);
});

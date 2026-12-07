import type {
  ChannelImport,
  ImportMeta,
  Listing,
  OrderLine,
  Payout,
  ProvidedSession,
  SettlementLine,
  Statement,
} from '../model/schemas';

/** Données fusionnées de tous les imports d'une boutique, tous canaux confondus. */
export interface MergedData {
  /** Imports retenus, du plus ancien au plus récent. */
  imports: ImportMeta[];
  /** Fichiers ignorés parce que déjà importés (même empreinte). */
  duplicates: ImportMeta[];
  orderLines: OrderLine[];
  settlementLines: SettlementLine[];
  statements: Statement[];
  payouts: Payout[];
  listings: Listing[];
  /** Sessions de live fournies par un canal (`docs/03` §12.1). */
  sessions: ProvidedSession[];
}

const SEP = '\u001f';

/**
 * Ordre de fraîcheur d'un import (docs/03 §1.1) : date de génération du fichier, à défaut la fin de sa
 * période couverte ; à égalité, l'ordre de dépôt.
 */
function recency(meta: ImportMeta): number {
  return (meta.generatedAt ?? meta.coversTo)?.getTime() ?? Number.NEGATIVE_INFINITY;
}

function upsert<T>(map: Map<string, T>, key: string, value: T): void {
  map.set(key, value); // une clé existante garde sa place, sa valeur est remplacée
}

/**
 * Fusionne des imports (docs/03 §1). Pour chaque clé, la version de l'import le plus récent gagne ;
 * une ligne absente d'un import plus récent reste (les exports sont des fenêtres, pas des photos complètes).
 * Un fichier déjà importé (même empreinte) est ignoré et signalé. Fusionner deux fois ne change rien.
 * Clés : ligne de commande `(canal, commande, fiche)` ; ligne de règlement `(canal, clé de l'adaptateur)` ;
 * relevé `(canal, relevé)` ; versement `(canal, versement)` ; fiche `(canal, fiche)` ; session `(canal, live)`.
 */
export function mergeImports(imports: readonly ChannelImport[]): MergedData {
  const seen = new Set<string>();
  const kept: ChannelImport[] = [];
  const duplicates: ImportMeta[] = [];
  for (const imp of imports) {
    if (seen.has(imp.meta.sha256)) duplicates.push(imp.meta);
    else {
      seen.add(imp.meta.sha256);
      kept.push(imp);
    }
  }
  const ordered = kept
    .map((imp, index) => ({ imp, index }))
    .sort((a, b) => recency(a.imp.meta) - recency(b.imp.meta) || a.index - b.index)
    .map(({ imp }) => imp);

  const orderLines = new Map<string, OrderLine>();
  const settlementLines = new Map<string, SettlementLine>();
  const statements = new Map<string, Statement>();
  const payouts = new Map<string, Payout>();
  const listings = new Map<string, Listing>();
  const sessions = new Map<string, ProvidedSession>();

  for (const imp of ordered) {
    for (const l of imp.orderLines)
      upsert(orderLines, [l.channel, l.orderId, l.listingKey].join(SEP), l);
    for (const l of imp.settlementLines)
      upsert(settlementLines, [l.channel, l.lineKey].join(SEP), l);
    for (const s of imp.statements) upsert(statements, [s.channel, s.statementId].join(SEP), s);
    for (const p of imp.payouts) upsert(payouts, [p.channel, p.payoutId].join(SEP), p);
    for (const s of imp.sessions) upsert(sessions, [s.channel, s.sessionKey].join(SEP), s);
    for (const l of imp.listings) {
      const key = [l.channel, l.listingKey].join(SEP);
      const previous = listings.get(key);
      upsert(listings, key, previous ? mergeListing(previous, l) : l);
    }
  }

  return {
    imports: ordered.map((i) => i.meta),
    duplicates,
    orderLines: [...orderLines.values()],
    settlementLines: [...settlementLines.values()],
    statements: [...statements.values()],
    payouts: [...payouts.values()],
    listings: [...listings.values()],
    sessions: [...sessions.values()],
  };
}

function minDate(a: Date | null, b: Date | null): Date | null {
  if (a === null) return b;
  if (b === null) return a;
  return a <= b ? a : b;
}

/** Les attributs d'une fiche sont ceux de sa vente la plus récente ; la première apparition est conservée. */
function mergeListing(previous: Listing, next: Listing): Listing {
  const nextIsNewer =
    previous.lastSeenAt === null ||
    (next.lastSeenAt !== null && next.lastSeenAt >= previous.lastSeenAt);
  const base = nextIsNewer ? next : previous;
  return { ...base, firstSeenAt: minDate(previous.firstSeenAt, next.firstSeenAt) };
}

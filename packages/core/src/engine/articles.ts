import type { ArticleVariant, Catalog, LinkRefusal } from '../model/settings';
import type { ChannelId, Listing } from '../model/schemas';
import { PARAMS } from './params';

/**
 * Articles et fiches (docs/03 §12.3). Un article (ses variantes) porte le prix d'achat et le stock ; une fiche
 * est la façon dont un canal le connaît. Rattachement : même référence → automatique ; sinon un article est créé
 * depuis la fiche, et les articles au nom proche sont **proposés**, jamais rattachés sans accord (CLAUDE.md,
 * règle 11).
 */

/** Référence comparée sans casse ni espaces. */
export function normalizeSku(sku: string): string {
  return sku.toLowerCase().replace(/\s+/g, '');
}

/** Nom comparé sans accents, sans casse ni ponctuation. */
export function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Trigrammes d'un nom, à la manière de `pg_trgm` : chaque mot bordé de deux espaces devant, un derrière. */
function trigrams(name: string): Set<string> {
  const out = new Set<string>();
  for (const word of normalizeName(name).split(' ')) {
    if (!word) continue;
    const padded = `  ${word} `;
    const chars = [...padded];
    for (let i = 0; i + 3 <= chars.length; i++) out.add(chars.slice(i, i + 3).join(''));
  }
  return out;
}

/** Similarité de trigrammes : trigrammes communs / trigrammes distincts des deux noms (0 à 1). */
export function trigramSimilarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common += 1;
  return common / (ta.size + tb.size - common);
}

export interface LinkCandidate {
  articleId: string;
  variantId: string;
  name: string;
  score: number;
}

export interface LinkProposal {
  channel: ChannelId;
  listingKey: string;
  title: string;
  /** Variante créée automatiquement depuis la fiche, que la proposition remplacerait. */
  createdVariantId: string;
  candidates: LinkCandidate[];
}

export interface LinkResult {
  catalog: Catalog;
  /** Fiches rattachées automatiquement par leur référence. */
  linkedBySku: { channel: ChannelId; listingKey: string; variantId: string }[];
  /** Variantes créées depuis une fiche sans correspondance. */
  created: string[];
  proposals: LinkProposal[];
}

const label = (v: Pick<ArticleVariant, 'name' | 'variation'>) =>
  v.variation ? `${v.name} ${v.variation}` : v.name;

function isRefused(refusals: readonly LinkRefusal[], l: Listing, variantId: string): boolean {
  return refusals.some(
    (r) => r.channel === l.channel && r.listingKey === l.listingKey && r.variantId === variantId,
  );
}

/** Les articles au nom le plus proche, au-dessus du seuil, hors refus mémorisés (un par article, le meilleur). */
export function candidatesFor(
  listing: Listing,
  variants: readonly ArticleVariant[],
  refusals: readonly LinkRefusal[],
): LinkCandidate[] {
  const best = new Map<string, LinkCandidate>();
  const name = label({ name: listing.title, variation: listing.variation });
  for (const v of variants) {
    if (isRefused(refusals, listing, v.id)) continue;
    const score = trigramSimilarity(name, label(v));
    if (score < PARAMS.linkSimilarityThreshold) continue;
    const current = best.get(v.articleId);
    if (!current || score > current.score) {
      best.set(v.articleId, { articleId: v.articleId, variantId: v.id, name: label(v), score });
    }
  }
  return [...best.values()]
    .sort((a, b) => b.score - a.score || a.variantId.localeCompare(b.variantId))
    .slice(0, PARAMS.linkMaxProposals);
}

/**
 * Rattache les fiches nouvelles. Ordre : même référence (automatique) → sinon un article est créé depuis la
 * fiche (une fiche = un article) et les articles au nom proche sont proposés → sinon manuel.
 * Les fiches d'un même canal au même titre forment un seul article à plusieurs variantes (§5).
 */
export function linkListings(listings: readonly Listing[], catalog: Catalog): LinkResult {
  const variants = [...catalog.variants];
  const links = [...catalog.links];
  const linked = new Set(links.map((l) => `${l.channel}\u001f${l.listingKey}`));
  const result: LinkResult = {
    catalog,
    linkedBySku: [],
    created: [],
    proposals: [],
  };
  const sorted = [...listings].sort(
    (a, b) => a.channel.localeCompare(b.channel) || a.listingKey.localeCompare(b.listingKey),
  );
  for (const listing of sorted) {
    if (linked.has(`${listing.channel}\u001f${listing.listingKey}`)) continue;
    const sku = listing.sellerSku ? normalizeSku(listing.sellerSku) : '';
    const sameSku = sku
      ? variants
          .filter((v) => v.sellerSku !== null && normalizeSku(v.sellerSku) === sku)
          .sort((a, b) => a.id.localeCompare(b.id))[0]
      : undefined;
    if (sameSku) {
      links.push({
        channel: listing.channel,
        listingKey: listing.listingKey,
        variantId: sameSku.id,
        how: 'sku',
      });
      result.linkedBySku.push({
        channel: listing.channel,
        listingKey: listing.listingKey,
        variantId: sameSku.id,
      });
      continue;
    }
    const candidates = candidatesFor(listing, variants, catalog.refusals);
    const sibling = variants.find(
      (v) =>
        v.id.startsWith(`v:${listing.channel}:`) &&
        normalizeName(v.name) === normalizeName(listing.title),
    );
    const variant: ArticleVariant = {
      id: `v:${listing.channel}:${listing.listingKey}`,
      articleId: sibling?.articleId ?? `a:${listing.channel}:${listing.listingKey}`,
      name: listing.title,
      variation: listing.variation,
      sellerSku: listing.sellerSku,
      purchasePrices: [],
      stockStart: null,
      stockEvents: [],
    };
    variants.push(variant);
    links.push({
      channel: listing.channel,
      listingKey: listing.listingKey,
      variantId: variant.id,
      how: 'created',
    });
    result.created.push(variant.id);
    // Les variantes du même article (même titre, même canal) ne se proposent pas entre elles.
    const others = candidates.filter((c) => c.articleId !== variant.articleId);
    if (others.length) {
      result.proposals.push({
        channel: listing.channel,
        listingKey: listing.listingKey,
        title: listing.title,
        createdVariantId: variant.id,
        candidates: others,
      });
    }
  }
  result.catalog = { ...catalog, variants, links };
  return result;
}

/**
 * Fusionne deux variantes : les fiches de `dropId` sont rattachées à `keepId`, qui reprend le prix d'achat et
 * le stock de `dropId` s'il n'en a pas. Sert aussi à confirmer une proposition.
 */
export function mergeVariants(catalog: Catalog, keepId: string, dropId: string): Catalog {
  const keep = catalog.variants.find((v) => v.id === keepId);
  const drop = catalog.variants.find((v) => v.id === dropId);
  if (!keep || !drop || keepId === dropId) return catalog;
  const merged: ArticleVariant = {
    ...keep,
    purchasePrices: keep.purchasePrices.length ? keep.purchasePrices : drop.purchasePrices,
    stockStart: keep.stockStart ?? drop.stockStart,
    stockEvents: [...keep.stockEvents, ...drop.stockEvents],
  };
  return {
    ...catalog,
    variants: catalog.variants
      .filter((v) => v.id !== dropId)
      .map((v) => (v.id === keepId ? merged : v)),
    links: catalog.links.map((l) =>
      l.variantId === dropId ? { ...l, variantId: keepId, how: 'manual' as const } : l,
    ),
  };
}

/** Confirme une proposition : la fiche rejoint l'article proposé, la variante créée pour elle disparaît. */
export function acceptProposal(
  catalog: Catalog,
  proposal: LinkProposal,
  variantId: string,
): Catalog {
  return mergeVariants(catalog, variantId, proposal.createdVariantId);
}

/** Refuse une proposition : elle est mémorisée et ne revient plus. */
export function refuseProposal(
  catalog: Catalog,
  proposal: LinkProposal,
  variantId: string,
): Catalog {
  return {
    ...catalog,
    refusals: [
      ...catalog.refusals,
      { channel: proposal.channel, listingKey: proposal.listingKey, variantId },
    ],
  };
}

/** Propositions encore ouvertes pour les fiches créées automatiquement (après un refus, une autre, ou aucune). */
export function openProposals(listings: readonly Listing[], catalog: Catalog): LinkProposal[] {
  const out: LinkProposal[] = [];
  for (const l of listings) {
    const link = catalog.links.find(
      (x) => x.channel === l.channel && x.listingKey === l.listingKey,
    );
    if (link?.how !== 'created') continue;
    const own = catalog.variants.find((v) => v.id === link.variantId);
    const candidates = candidatesFor(
      l,
      catalog.variants.filter((v) => v.id !== link.variantId && v.articleId !== own?.articleId),
      catalog.refusals,
    );
    if (candidates.length) {
      out.push({
        channel: l.channel,
        listingKey: l.listingKey,
        title: l.title,
        createdVariantId: link.variantId,
        candidates,
      });
    }
  }
  return out;
}

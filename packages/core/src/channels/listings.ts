import type { Listing, OrderLine } from '../model/schemas';

/**
 * Une fiche par `listingKey` : titre, référence et prix affiché de la vente la plus récente, première vente
 * conservée. Commun aux adaptateurs.
 */
export function listingsOf(lines: readonly OrderLine[]): Listing[] {
  const byKey = new Map<string, Listing>();
  for (const l of lines) {
    const seen = byKey.get(l.listingKey);
    const isNewer = !seen || (seen.lastSeenAt !== null && l.createdAt >= seen.lastSeenAt);
    const firstSeenAt =
      seen?.firstSeenAt && seen.firstSeenAt < l.createdAt ? seen.firstSeenAt : l.createdAt;
    if (isNewer) {
      byKey.set(l.listingKey, {
        channel: l.channel,
        listingKey: l.listingKey,
        externalSkuId: l.externalSkuId,
        sellerSku: l.sellerSku,
        title: l.title,
        variation: l.variation,
        lastUnitPriceCents: l.unitPriceCents,
        firstSeenAt,
        lastSeenAt: l.createdAt,
      });
    } else {
      seen.firstSeenAt = firstSeenAt;
    }
  }
  return [...byKey.values()];
}

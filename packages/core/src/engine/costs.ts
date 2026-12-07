import type { ArticleVariant, Catalog, ShopSettings } from '../model/settings';
import type { ChannelId, OrderLine } from '../model/schemas';
import { localDateInTimeZone } from '../values/dates';
import type { LocalDate } from '../values/dates';
import { mulDivRound } from '../values/rounding';

/**
 * Coût unitaire retenu d'un prix d'achat saisi (docs/03 §5, §6.5, §12.6), arrondi au centime juste après la
 * conversion de TVA (« Arrondis ») :
 * - boutique non assujettie : coût TTC (HT × (1 + taux) si saisi HT) ;
 * - assujettie : coût HT (TTC / (1 + taux) si saisi TTC).
 */
export function costFromPurchasePrice(enteredCents: number, vat: ShopSettings['vat']): number {
  if (vat.registered) {
    return vat.purchasePricesIncludeVat
      ? mulDivRound(enteredCents, 10_000, 10_000 + vat.rateBps)
      : enteredCents;
  }
  return vat.purchasePricesIncludeVat
    ? enteredCents
    : mulDivRound(enteredCents, 10_000 + vat.rateBps, 10_000);
}

/**
 * Prix d'achat en vigueur à une date : le plus récent dont la date d'effet est passée. Une vente antérieure
 * au premier prix connu prend le premier prix. Aucun prix : `null` (coût inconnu, jamais 0).
 */
export function purchasePriceOn(variant: ArticleVariant, on: LocalDate): number | null {
  const prices = [...variant.purchasePrices].sort((a, b) =>
    (a.from ?? '').localeCompare(b.from ?? ''),
  );
  let current: number | null = prices[0]?.cents ?? null;
  for (const p of prices) if (p.from === null || p.from <= on) current = p.cents;
  return current;
}

export type CostSource = 'purchase_price' | 'channel_hint' | 'channel_average';

export interface LineCost {
  /** Coût d'une pièce, en centimes ; `null` : inconnu (« à compléter »). */
  unitCents: number | null;
  source: CostSource | null;
}

/** Index des fiches vers les variantes d'article, et résolution du coût d'une ligne. */
export class CostResolver {
  private readonly variantByListing = new Map<string, ArticleVariant>();

  constructor(
    catalog: Catalog,
    private readonly settings: ShopSettings,
  ) {
    const variants = new Map(catalog.variants.map((v) => [v.id, v]));
    for (const link of catalog.links) {
      const v = variants.get(link.variantId);
      if (v) this.variantByListing.set(listingId(link.channel, link.listingKey), v);
    }
  }

  variantOf(channel: ChannelId, listingKey: string): ArticleVariant | undefined {
    return this.variantByListing.get(listingId(channel, listingKey));
  }

  /**
   * Ordre de repli (docs/03 §5) : prix d'achat de l'article en vigueur à la date de la commande → coût fourni
   * par le canal sur la ligne → coût moyen par canal saisi par le vendeur → inconnu.
   */
  lineCost(line: OrderLine): LineCost {
    const variant = this.variantOf(line.channel, line.listingKey);
    if (variant) {
      const price = purchasePriceOn(
        variant,
        localDateInTimeZone(line.createdAt, this.settings.timeZone),
      );
      if (price !== null) {
        return {
          unitCents: costFromPurchasePrice(price, this.settings.vat),
          source: 'purchase_price',
        };
      }
    }
    if (line.unitCostHintCents !== null) {
      return { unitCents: line.unitCostHintCents, source: 'channel_hint' };
    }
    const average = this.settings.averageCostPerChannelCents[line.channel];
    if (average !== undefined) return { unitCents: average, source: 'channel_average' };
    return { unitCents: null, source: null };
  }

  /** Coût unitaire courant d'une fiche (prix en vigueur à une date), pour l'affichage. */
  listingUnitCost(channel: ChannelId, listingKey: string, on: LocalDate): number | null {
    const variant = this.variantOf(channel, listingKey);
    if (!variant) return null;
    const price = purchasePriceOn(variant, on);
    return price === null ? null : costFromPurchasePrice(price, this.settings.vat);
  }
}

export function listingId(channel: ChannelId, listingKey: string): string {
  return `${channel}\u001f${listingKey}`;
}

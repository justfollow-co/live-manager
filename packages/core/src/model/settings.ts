import { z } from 'zod';
import { channelIdSchema } from './schemas';

/**
 * Réglages de la boutique et catalogue des articles : ce que le vendeur saisit, en entrée du moteur.
 * Montants en centimes, taux en points de base (20 % = 2000), dates locales `YYYY-MM-DD` dans le fuseau
 * de la boutique.
 */

const cents = z.number().int();
const bps = z.number().int().min(0).max(100_000);
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Frais saisis par le vendeur pour un canal sans frais connus (docs/03 §12.8, rang 3). */
export const manualFeesSchema = z.object({
  /** « Sur 100 € vendus, combien la plateforme garde ? » */
  rateBps: bps,
  fixedPerOrderCents: cents.nonnegative().default(0),
});

/** Une saisie de dépense publicitaire : le total dépensé depuis le début, à une date (docs/03 §7). */
export const adsEntrySchema = z.object({
  on: localDate,
  cumulativeCents: cents.nonnegative(),
});

export const shopSettingsSchema = z.object({
  timeZone: z.string().min(1),
  currency: z.string().length(3),
  vat: z.object({
    registered: z.boolean(),
    rateBps: bps,
    /** Prix d'achat saisis TTC (sinon HT). */
    purchasePricesIncludeVat: z.boolean(),
  }),
  packagingCostPerOrderCents: cents.nonnegative(),
  /** « Les retours reviennent en stock » : pilote ensemble le stock et la marchandise revenue (§6.4, §8). */
  returnsBackToStock: z.boolean().default(true),
  /** Saisies de publicité par canal. */
  ads: z.record(channelIdSchema, z.array(adsEntrySchema)).default({}),
  manualFees: z.record(channelIdSchema, manualFeesSchema).default({}),
  /** Coût moyen d'une pièce par canal (enchères au titre générique, §12.3). */
  averageCostPerChannelCents: z.record(channelIdSchema, cents.nonnegative()).default({}),
  /** Seuil « stock bas », en pièces. */
  lowStockThreshold: z.number().int().nonnegative().default(3),
});

/** Prix d'achat en vigueur à partir d'une date (`null` : depuis toujours). Saisi HT ou TTC selon le réglage. */
export const purchasePriceSchema = z.object({
  from: localDate.nullable(),
  cents: cents.nonnegative(),
});

/** Mouvement de stock manuel daté : réassort (+), ou inventaire (le stock compté fait foi). */
export const stockEventSchema = z.object({
  at: z.date(),
  kind: z.enum(['restock', 'inventory']),
  qty: z.number().int(),
});

/** Variante d'article : ce que le vendeur a en stock (couleur, taille). Porte le prix d'achat et le stock. */
export const articleVariantSchema = z.object({
  id: z.string().min(1),
  articleId: z.string().min(1),
  name: z.string(),
  variation: z.string().nullable(),
  sellerSku: z.string().nullable(),
  purchasePrices: z.array(purchasePriceSchema),
  /** Stock de départ et sa date (`null` : stock non suivi). */
  stockStart: z.object({ qty: z.number().int(), at: z.date() }).nullable(),
  stockEvents: z.array(stockEventSchema).default([]),
});

/** Rattachement d'une fiche d'un canal à une variante d'article (docs/03 §12.3). */
export const listingLinkSchema = z.object({
  channel: channelIdSchema,
  listingKey: z.string().min(1),
  variantId: z.string().min(1),
  /** `sku` : même référence ; `created` : article créé depuis la fiche ; `manual` : choisi par le vendeur. */
  how: z.enum(['sku', 'created', 'manual']),
});

/** Proposition refusée : on ne la refait pas. */
export const linkRefusalSchema = z.object({
  channel: channelIdSchema,
  listingKey: z.string().min(1),
  variantId: z.string().min(1),
});

export const catalogSchema = z.object({
  variants: z.array(articleVariantSchema),
  links: z.array(listingLinkSchema),
  refusals: z.array(linkRefusalSchema).default([]),
});

export type ManualFees = z.infer<typeof manualFeesSchema>;
export type AdsEntry = z.infer<typeof adsEntrySchema>;
export type ShopSettings = z.infer<typeof shopSettingsSchema>;
export type PurchasePrice = z.infer<typeof purchasePriceSchema>;
export type StockEvent = z.infer<typeof stockEventSchema>;
export type ArticleVariant = z.infer<typeof articleVariantSchema>;
export type ListingLink = z.infer<typeof listingLinkSchema>;
export type LinkRefusal = z.infer<typeof linkRefusalSchema>;
export type Catalog = z.infer<typeof catalogSchema>;

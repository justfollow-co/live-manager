import { z } from 'zod';

/**
 * Modèle commun (docs/03 §12.1, docs/04 §3 et §6) : ce que tout adaptateur de canal produit.
 * Les schémas sont la source unique : les types en sont déduits, et la sortie d'un adaptateur est validée
 * à la frontière fichier → moteur. Montants en centimes entiers ; identifiants en chaînes.
 */

const cents = z.number().int();
const nullableCents = cents.nullable();
const id = z.string().min(1);
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Identifiant de canal (`docs/04` §3) : la liste vit dans le registre des adaptateurs. */
export const channelIdSchema = z.string().regex(/^[a-z][a-z0-9_]*$/);

/** Origine d'une commande selon la plateforme : live, fiche produit, vidéo… (`order_source`, docs/04 §6). */
export const orderSourceSchema = z.enum(['live', 'listing', 'video', 'other', 'unknown']);

export const orderLineSchema = z.object({
  channel: channelIdSchema,
  orderId: id,
  /** Clé de la fiche dans le canal ; avec `channel` et `orderId`, clé de la ligne. */
  listingKey: id,
  externalSkuId: z.string().nullable(),
  sellerSku: z.string().nullable(),
  title: z.string(),
  variation: z.string().nullable(),
  qty: z.number().int().nonnegative(),
  unitPriceCents: nullableCents,
  subtotalBeforeCents: cents,
  platformDiscountCents: cents,
  sellerDiscountCents: cents,
  /** Ce que la cliente paie pour la ligne. */
  linePaidCents: cents,
  isGift: z.boolean(),
  buyFormat: z.string().nullable(),
  /** Coût fourni par le canal (ex. coût saisi sur la fiche), sinon `null`. */
  unitCostHintCents: nullableCents,
  // Niveau commande, répété à l'identique sur chaque ligne de la commande
  createdAt: z.date(),
  paidAt: z.date().nullable(),
  shippedAt: z.date().nullable(),
  deliveredAt: z.date().nullable(),
  cancelledAt: z.date().nullable(),
  isCancelled: z.boolean(),
  neverPaid: z.boolean(),
  cancelBy: z.string().nullable(),
  cancelReason: z.string().nullable(),
  /** Statut tel qu'affiché par la plateforme (traduit) : affichage seulement, jamais de logique dessus. */
  statusRaw: z.string(),
  orderAmountCents: cents,
  shippingPaidCents: cents,
  shippingOriginalCents: nullableCents,
  shippingSellerDiscountCents: nullableCents,
  shippingPlatformDiscountCents: cents,
  currency: z.string().nullable(),
  orderSource: orderSourceSchema,
  /** Libellé d'origine de la plateforme (ex. `LIVE`, `Product cards`). */
  orderSourceRaw: z.string().nullable(),
  /** Identifiant du live fourni par le canal (`null` quand les lives sont détectés). */
  providedSessionKey: z.string().nullable(),
  creatorHandle: z.string().nullable(),
  /** Empreinte de l'acheteuse fournie par le contexte : jamais le pseudo en clair (CLAUDE.md, règle 4). */
  buyerKey: z.string().nullable(),
  country: z.string().nullable(),
  countryCode: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullable(),
  region: z.string().nullable(),
  paymentMethod: z.string().nullable(),
  packageId: z.string().nullable(),
});

/**
 * Familles de postes d'un règlement, communes à tous les canaux (docs/03 §12.2). Chaque adaptateur classe ses
 * postes ; un poste inconnu va dans `other`, jamais à la trappe : la somme des familles égale le règlement.
 */
export const settlementFamilySchema = z.enum([
  'payment',
  'platform_support',
  'refunds',
  'commission',
  'payment_fees',
  'shipping',
  'fee_taxes',
  /** Publicité prélevée sur le règlement : sortie des frais, elle va sur la ligne publicité (docs/03 §6.4). */
  'ads',
  'other',
]);
export const SETTLEMENT_FAMILIES = settlementFamilySchema.options;

/**
 * Montants d'une ligne de règlement sous des noms communs, lus par le moteur (l'adaptateur fait la traduction).
 * Signes de la plateforme : frais et remboursements négatifs.
 */
export const settlementAmountsSchema = z.object({
  /** Payé par la cliente, port compris. */
  customerPayment: cents,
  /** Aides de la plateforme sur le prix (coupons), reversées au vendeur. */
  platformDiscounts: cents,
  /** Remboursé à la cliente (≤ 0). */
  customerRefund: cents,
  /** Sous-total des articles avant remises : sert à reconnaître une pièce revenue (docs/03 §9). */
  grossSales: cents,
  /** Remboursement du sous-total des articles (≤ 0). */
  grossSalesRefund: cents,
  /** Ventes nettes, port net, frais, ajustements : leur somme est le règlement (détail de la marge). */
  netSales: cents,
  shippingNet: cents,
  fees: cents,
  adjustments: cents,
  /** Commission de la plateforme (≤ 0), comprise dans `fees`. */
  commission: cents,
  /**
   * Publicité prélevée sur le règlement (≤ 0), comprise dans `fees`. Le moteur la sort des frais : elle n'est
   * comptée qu'une fois, sur la ligne publicité (docs/03 §6.4).
   */
  ads: cents,
});

export const settlementLineSchema = z.object({
  channel: channelIdSchema,
  /** Clé de dédoublonnage de la ligne, construite par l'adaptateur. */
  lineKey: id,
  statementId: z.string().nullable(),
  payoutId: z.string().nullable(),
  /** `order` pour une ligne de commande, sinon le type d'ajustement de la plateforme. */
  type: z.string(),
  isOrderLine: z.boolean(),
  orderId: z.string().nullable(),
  listingKey: z.string().nullable(),
  /** Référence d'origine (commande ou ajustement). */
  referenceId: z.string().nullable(),
  adjustmentReason: z.string().nullable(),
  settledOn: localDate.nullable(),
  orderCreatedOn: localDate.nullable(),
  qty: z.number().int(),
  totalSettlementCents: cents,
  currency: z.string().nullable(),
  /** Tous les postes numériques d'origine, en centimes, sous leur nom d'origine : rien n'est perdu. */
  components: z.record(z.string(), cents),
  amounts: settlementAmountsSchema,
  /** Classement des postes par famille ; somme = `totalSettlementCents`. */
  families: z.record(settlementFamilySchema, cents),
});

export const statementSchema = z.object({
  channel: channelIdSchema,
  statementId: id,
  statementOn: localDate.nullable(),
  payoutId: z.string().nullable(),
  status: z.string().nullable(),
  totalCents: cents,
});

export const payoutSchema = z.object({
  channel: channelIdSchema,
  payoutId: id,
  initiatedOn: localDate.nullable(),
  completedOn: localDate.nullable(),
  status: z.string().nullable(),
  /** Versement effectué (statut « payé » de la plateforme). */
  isPaid: z.boolean(),
  amountCents: cents,
});

export const listingSchema = z.object({
  channel: channelIdSchema,
  listingKey: id,
  externalSkuId: z.string().nullable(),
  sellerSku: z.string().nullable(),
  title: z.string(),
  variation: z.string().nullable(),
  lastUnitPriceCents: nullableCents,
  firstSeenAt: z.date().nullable(),
  lastSeenAt: z.date().nullable(),
});

export const providedSessionSchema = z.object({
  channel: channelIdSchema,
  sessionKey: id,
  title: z.string().nullable(),
  startsAt: z.date(),
  endsAt: z.date().nullable(),
  /**
   * Chiffres du live calculés par la plateforme, quand elle les donne (docs/03 §12.2) ; sinon `null`.
   * Les acheteuses y sont comptées par la plateforme : aucun identifiant d'acheteuse chez nous (docs/03 §12.2).
   */
  stats: z
    .object({
      buyers: z.number().int().nonnegative(),
      newBuyers: z.number().int().nonnegative(),
      returningBuyers: z.number().int().nonnegative(),
      /** Estimation des gains par la plateforme : affichée à part, jamais mélangée à nos calculs. */
      platformEstimateCents: nullableCents,
    })
    .nullable(),
});

export const importWarningSchema = z.object({
  code: z.string(),
  message: z.string(),
  details: z.record(z.string(), z.string()),
});

export const importMetaSchema = z.object({
  channel: channelIdSchema,
  /** Type de fichier (`<canal>.<type>`), qui est aussi l'identifiant de son tutoriel. */
  fileKind: z.string(),
  fileName: z.string(),
  /** Empreinte SHA-256 du fichier (hexadécimal) : un fichier déjà importé est ignoré. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  /** Date de génération lue dans le nom du fichier, quand elle y est. */
  generatedAt: z.date().nullable(),
  rows: z.number().int().nonnegative(),
  orders: z.number().int().nonnegative(),
  coversFrom: z.date().nullable(),
  coversTo: z.date().nullable(),
  /** Export filtré (un seul statut) : annulations inconnues sur la période. */
  isPartial: z.boolean(),
  hasCancellations: z.boolean(),
  warnings: z.array(importWarningSchema),
});

export const channelImportSchema = z.object({
  orderLines: z.array(orderLineSchema),
  settlementLines: z.array(settlementLineSchema),
  statements: z.array(statementSchema),
  payouts: z.array(payoutSchema),
  sessions: z.array(providedSessionSchema),
  listings: z.array(listingSchema),
  meta: importMetaSchema,
});

export type ChannelId = z.infer<typeof channelIdSchema>;
export type OrderSource = z.infer<typeof orderSourceSchema>;
export type OrderLine = z.infer<typeof orderLineSchema>;
export type SettlementLine = z.infer<typeof settlementLineSchema>;
export type SettlementFamily = z.infer<typeof settlementFamilySchema>;
export type SettlementAmounts = z.infer<typeof settlementAmountsSchema>;
export type Statement = z.infer<typeof statementSchema>;
export type Payout = z.infer<typeof payoutSchema>;
export type Listing = z.infer<typeof listingSchema>;
export type ProvidedSession = z.infer<typeof providedSessionSchema>;
export type ImportWarning = z.infer<typeof importWarningSchema>;
export type ImportMeta = z.infer<typeof importMetaSchema>;
export type ChannelImport = z.infer<typeof channelImportSchema>;

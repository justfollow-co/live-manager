import type { ShopSettings } from '../model/settings';
import type { ChannelId, OrderLine, SettlementLine } from '../model/schemas';
import { ratio } from '../values/rounding';
import type { CostResolver } from './costs';
import type { Order } from './orders';
import { PARAMS } from './params';
import type { SettledAmounts } from './settlements';
import { detectReturns, orderLineKey, settledByOrderLine, settledExAds } from './settlements';

/** Ce qui permet d'estimer la recette d'une pièce pas encore réglée (docs/03 §12.8, rangs 2 et 3). */
export interface FeeEstimate {
  /** Part du prix de revente reversée au vendeur (0,86 = 86 %). */
  keptRatio: number;
  source: 'observed' | 'manual_rate';
}

/**
 * Prix, coût, marges et retours d'un groupe de lignes vendues (docs/03 §5, §9, §12.4). Montants en centimes ;
 * les montants « par pièce » sont des moyennes exactes, arrondies à l'affichage seulement.
 */
export interface ProductReport {
  channel: ChannelId;
  /** Fiches du groupe. */
  listingKeys: string[];
  variantId: string | null;
  sellerSku: string | null;
  title: string;
  variation: string | null;
  isGift: boolean;
  pieces: number;
  /** Lignes de commande (une commande peut en avoir plusieurs pour la même fiche). */
  orders: number;
  revenuePaidCents: number;
  platformDiscountsCents: number;
  /** CA vendeur = payé + coupons de la plateforme. */
  revenueSellerCents: number;
  /** Coût d'une pièce en vigueur à la dernière vente ; `null` : « à compléter ». */
  unitCostCents: number | null;
  /** Coût des pièces vendues ; `null` dès qu'une pièce n'a pas de coût. */
  costTotalCents: number | null;
  missingCostPieces: number;
  /** « Marge brute » : avant frais de la plateforme. */
  grossMarginCents: number | null;
  grossMarginRate: number | null;
  refundedCents: number;
  returnedPieces: number;
  returnRate: number | null;
  /** Prix de revente (liste des articles) : CA vendeur / pièces, commandes payées non annulées. */
  resalePriceCents: number | null;
  /** Pièces de la base de la marge : lignes réglées sans remboursement. */
  piecesSettled: number;
  /** Prix de la base : CA vendeur / pièces sur les lignes de la base (ou prix de revente si estimé). */
  marginPriceCents: number | null;
  netPerPieceCents: number | null;
  netPerPieceEstimated: boolean;
  netSalesPerPieceCents: number | null;
  feesPerPieceCents: number | null;
  shippingNetPerPieceCents: number | null;
  adjustmentsPerPieceCents: number | null;
  /** Coût moyen d'une pièce de la base. */
  costPerPieceCents: number | null;
  /** « Marge » : après frais, par pièce. */
  marginPerPieceCents: number | null;
  marginRate: number | null;
  /**
   * Boutique assujettie à la TVA : prix, recettes et marges sont TTC (pastille « TTC »). Rien n'est converti en
   * HT tant que la règle n'est pas validée (docs/03 §6.5).
   */
  vatIncluded: boolean;
  firstSaleAt: Date;
  lastSaleAt: Date;
  /** Pièces vendues dans les 3 et 7 premiers jours (réussite d'un lancement, §5). */
  piecesFirst3Days: number;
  piecesFirst7Days: number;
}

export interface ProductInput {
  orders: readonly Order[];
  ordersByKey: ReadonlyMap<string, Order>;
  settlementLines: readonly SettlementLine[];
  costs: CostResolver;
  settings: ShopSettings;
  /** Estimation de la recette par canal, quand aucune pièce n'est réglée. */
  feeEstimates: ReadonlyMap<ChannelId, FeeEstimate>;
}

interface Sold {
  order: Order;
  line: OrderLine;
}

const DAY_MS = 86_400_000;

function groupReport(
  sold: readonly Sold[],
  variantId: string | null,
  settled: ReadonlyMap<string, SettledAmounts>,
  returned: ReadonlyMap<string, number>,
  input: ProductInput,
): ProductReport {
  const first = sold[0];
  if (!first) throw new Error('groupe vide');
  const { line: head } = first;
  const pieces = sold.reduce((s, x) => s + x.line.qty, 0);
  const paid = sold.reduce((s, x) => s + x.line.linePaidCents, 0);
  const discounts = sold.reduce((s, x) => s + x.line.platformDiscountCents, 0);
  const seller = paid + discounts;
  const listingKeys = [...new Set(sold.map((x) => x.line.listingKey))];

  // La fusion garde une seule ligne par (canal, commande, fiche) : chaque clé n'apparaît qu'une fois.
  const keyOf = (x: Sold) => orderLineKey(x.order.channel, x.order.orderId, x.line.listingKey);
  let costTotal: number | null = 0;
  let missingCostPieces = 0;
  const costOf = new Map<string, number | null>();
  for (const x of sold) {
    const c = input.costs.lineCost(x.line).unitCents;
    costOf.set(keyOf(x), c);
    if (c === null) {
      missingCostPieces += x.line.qty;
      costTotal = null;
    } else if (costTotal !== null) costTotal += c * x.line.qty;
  }
  const byTime = [...sold].sort(
    (a, b) => a.order.createdAt.getTime() - b.order.createdAt.getTime(),
  );
  const firstSaleAt = byTime[0]?.order.createdAt ?? head.createdAt;
  const lastSaleAt = byTime[byTime.length - 1]?.order.createdAt ?? head.createdAt;
  const lastLine = byTime[byTime.length - 1]?.line ?? head;
  const unitCost = input.costs.lineCost(lastLine).unitCents;

  let refunded = 0;
  let returnedPieces = 0;
  for (const x of sold) {
    refunded += -(settled.get(keyOf(x))?.grossSalesRefund ?? 0);
    returnedPieces += returned.get(keyOf(x)) ?? 0;
  }

  // Fenêtre de la marge : 30 derniers jours de vente, ou tout s'il y a moins de 10 pièces dedans (§12.4).
  const windowStart = lastSaleAt.getTime() - PARAMS.marginWindowMs;
  let window = sold.filter((x) => x.order.createdAt.getTime() >= windowStart);
  if (window.reduce((s, x) => s + x.line.qty, 0) < PARAMS.marginMinPieces) window = [...sold];
  const windowPieces = window.reduce((s, x) => s + x.line.qty, 0);
  const resale =
    windowPieces === 0
      ? null
      : window.reduce((s, x) => s + x.line.linePaidCents + x.line.platformDiscountCents, 0) /
        windowPieces;

  // Base de la marge : lignes réglées sans remboursement ; prix et recette pris sur ces mêmes lignes.
  const base = window.flatMap((x) => {
    const v = settled.get(keyOf(x));
    return v !== undefined && v.customerRefund === 0 ? [{ ...x, v }] : [];
  });
  const basePieces = base.reduce((s, x) => s + x.line.qty, 0);
  const perBase = (f: (v: SettledAmounts) => number) =>
    base.reduce((s, x) => s + f(x.v), 0) / basePieces;

  let marginPrice: number | null = resale;
  let net: number | null = null;
  let estimated = false;
  let parts: { sales: number; fees: number; shipping: number; adjustments: number } | null = null;
  let costPool: readonly Sold[] = window;
  if (basePieces > 0) {
    marginPrice =
      base.reduce((s, x) => s + x.line.linePaidCents + x.line.platformDiscountCents, 0) /
      basePieces;
    // Publicité prélevée sur le règlement : hors marge de l'article, comptée sur la ligne publicité (§6.4).
    net = perBase(settledExAds);
    parts = {
      sales: perBase((v) => v.netSales),
      fees: perBase((v) => v.fees - v.ads),
      shipping: perBase((v) => v.shippingNet),
      adjustments: perBase((v) => v.adjustments),
    };
    costPool = base;
  } else {
    const estimate = input.feeEstimates.get(head.channel);
    if (resale !== null && estimate) {
      net = resale * estimate.keptRatio;
      estimated = true;
    }
  }
  const poolPieces = costPool.reduce((s, x) => s + x.line.qty, 0);
  let costPerPiece: number | null = null;
  if (poolPieces > 0 && costPool.every((x) => costOf.get(keyOf(x)) !== null)) {
    costPerPiece =
      costPool.reduce((s, x) => s + (costOf.get(keyOf(x)) ?? 0) * x.line.qty, 0) / poolPieces;
  }
  const margin = net !== null && costPerPiece !== null ? net - costPerPiece : null;
  const gross = costTotal === null ? null : seller - costTotal;

  const within = (days: number) =>
    sold
      .filter((x) => x.order.createdAt.getTime() < firstSaleAt.getTime() + days * DAY_MS)
      .reduce((s, x) => s + x.line.qty, 0);

  return {
    channel: head.channel,
    listingKeys,
    variantId,
    sellerSku: head.sellerSku,
    title: head.title,
    variation: head.variation,
    isGift: head.isGift,
    pieces,
    orders: sold.length,
    revenuePaidCents: paid,
    platformDiscountsCents: discounts,
    revenueSellerCents: seller,
    unitCostCents: unitCost,
    costTotalCents: costTotal,
    missingCostPieces,
    grossMarginCents: gross,
    grossMarginRate: gross === null ? null : (ratio(gross, seller) ?? 0),
    refundedCents: refunded,
    returnedPieces,
    returnRate: ratio(returnedPieces, pieces),
    resalePriceCents: resale,
    piecesSettled: basePieces,
    marginPriceCents: marginPrice,
    netPerPieceCents: net,
    netPerPieceEstimated: estimated,
    netSalesPerPieceCents: parts?.sales ?? null,
    feesPerPieceCents: parts?.fees ?? null,
    shippingNetPerPieceCents: parts?.shipping ?? null,
    adjustmentsPerPieceCents: parts?.adjustments ?? null,
    costPerPieceCents: costPerPiece,
    marginPerPieceCents: margin,
    marginRate: margin === null || !marginPrice ? null : margin / marginPrice,
    vatIncluded: input.settings.vat.registered,
    firstSaleAt,
    lastSaleAt,
    piecesFirst3Days: within(3),
    piecesFirst7Days: within(7),
  };
}

function prepare(input: ProductInput) {
  const settled = settledByOrderLine(input.ordersByKey, input.settlementLines);
  const returned = new Map<string, number>();
  for (const r of detectReturns(input.ordersByKey, input.settlementLines)) {
    const key = orderLineKey(r.channel, r.orderId, r.listingKey);
    returned.set(key, (returned.get(key) ?? 0) + r.qty);
  }
  const sold: Sold[] = [];
  for (const order of input.orders) {
    if (order.isCancelled) continue;
    for (const line of order.lines) sold.push({ order, line });
  }
  return { settled, returned, sold };
}

function sortReports(reports: ProductReport[]): ProductReport[] {
  return reports.sort(
    (a, b) =>
      b.revenuePaidCents - a.revenuePaidCents ||
      a.channel.localeCompare(b.channel) ||
      (a.listingKeys[0] ?? '').localeCompare(b.listingKeys[0] ?? ''),
  );
}

/** Un rapport par fiche d'un canal (`products.json`). */
export function listingReports(input: ProductInput): ProductReport[] {
  const { settled, returned, sold } = prepare(input);
  const groups = new Map<string, Sold[]>();
  for (const x of sold) {
    const key = `${x.line.channel}\u001f${x.line.listingKey}`;
    groups.set(key, [...(groups.get(key) ?? []), x]);
  }
  return sortReports(
    [...groups.values()].map((g) => {
      const head = g[0]?.line;
      const variant = head ? input.costs.variantOf(head.channel, head.listingKey) : undefined;
      return groupReport(g, variant?.id ?? null, settled, returned, input);
    }),
  );
}

/**
 * Un rapport par variante d'article et par canal (§12.4 : « pour chaque article et chaque canal ») : les fiches
 * d'un même article sur un canal sont réunies. Une fiche non rattachée reste seule.
 */
export function articleReports(input: ProductInput): ProductReport[] {
  const { settled, returned, sold } = prepare(input);
  const groups = new Map<string, { variantId: string | null; sold: Sold[] }>();
  for (const x of sold) {
    const variant = input.costs.variantOf(x.line.channel, x.line.listingKey);
    const key = `${x.line.channel}\u001f${variant ? `v:${variant.id}` : `l:${x.line.listingKey}`}`;
    const g = groups.get(key) ?? { variantId: variant?.id ?? null, sold: [] };
    g.sold.push(x);
    groups.set(key, g);
  }
  return sortReports(
    [...groups.values()].map((g) => groupReport(g.sold, g.variantId, settled, returned, input)),
  );
}

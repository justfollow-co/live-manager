import { WarningCollector } from '../../files/columns';
import { readTabularFile } from '../../files/read';
import { messagesFr } from '../../messages/fr';
import type { OrderLine, ProvidedSession, SettlementLine } from '../../model/schemas';
import { parseMoney } from '../../values/money';
import { allocateCents } from '../../values/rounding';
import { listingsOf } from '../listings';
import type { AdapterImport, ApiResponse } from '../types';
import type { ParseContext } from '../types';
import {
  PageResponseOrderItemSchema,
  PageResponseOrderSchema,
  PageResponseShowSchema,
  ReportSchema,
  ShowAnalyticsSchema,
} from './api-schemas.gen';
import type { Money, Order, OrderItem, Show, ShowAnalytics } from './api-schemas.gen';
import { CHANNEL_ID } from './constants';
import { readFinancialReport } from './report';
import { route } from './routes';

/** Montant `Money` → centimes, par lecture de la chaîne, jamais par flottant (docs/02c §1). */
export function moneyCents(m: Money | null | undefined): number {
  if (!m) return 0;
  const parsed = parseMoney(m.amount);
  if (parsed === undefined || parsed === null) {
    throw new Error(`Montant Whatnot illisible : « ${m.amount} »`);
  }
  return parsed.cents;
}

/**
 * Clé de fiche (docs/02c §4) : variante, sinon produit, sinon référence, sinon titre normalisé. Préfixée par
 * sa nature : deux natures ne se confondent jamais.
 */
export function listingKeyOf(item: OrderItem): string {
  if (item.variant_id) return `variant:${item.variant_id}`;
  if (item.product_id) return `product:${item.product_id}`;
  const sku = item.purchased_item?.sku?.trim();
  if (sku) return `sku:${sku}`;
  return `title:${(item.purchased_item?.title ?? '').trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

/** Commande annulée (docs/02c §4) : `cancelled` ou `failed` ; `failed` = paiement refusé, jamais payée. */
const CANCELLED = new Set(['cancelled', 'failed']);

/**
 * Lignes d'une commande et de ses articles. CA produits = sous-total − coupon vendeur, réparti entre les
 * lignes au prorata de `prix unitaire × quantité` (docs/02c §4). Les champs de niveau commande sont répétés
 * à l'identique sur chaque ligne. `buyer` n'est jamais lu (docs/02c §6).
 */
export function orderLinesOf(
  order: Order & { created_at: string },
  items: readonly OrderItem[],
): OrderLine[] {
  const a = order.amounts;
  const subtotal = moneyCents(a.subtotal);
  const discount = a.applied_discount ? moneyCents(a.applied_discount.amount) : 0;
  const weights = items.map((i) => moneyCents(i.unit_price) * i.quantity);
  const before = allocateCents(subtotal, weights);
  const paid = allocateCents(subtotal - discount, weights);
  const createdAt = new Date(order.created_at);
  const cancelled = CANCELLED.has(order.status);
  const shipping = moneyCents(a.shipping);
  return items.map((item, i) => ({
    channel: CHANNEL_ID,
    orderId: order.id,
    listingKey: listingKeyOf(item),
    externalSkuId: item.variant_id ?? item.product_id ?? null,
    sellerSku: item.purchased_item?.sku?.trim() || item.variant_external_id || null,
    title: item.purchased_item?.title ?? '',
    variation: null,
    qty: item.quantity,
    unitPriceCents: moneyCents(item.unit_price),
    subtotalBeforeCents: before[i] ?? 0,
    platformDiscountCents: 0,
    sellerDiscountCents: (before[i] ?? 0) - (paid[i] ?? 0),
    linePaidCents: paid[i] ?? 0,
    isGift: order.transaction_type === 'giveaway',
    buyFormat: order.transaction_type ?? null,
    unitCostHintCents: null,
    createdAt,
    // L'API ne donne pas l'heure du paiement : jamais devinée.
    paidAt: null,
    shippedAt: null,
    deliveredAt: null,
    cancelledAt: order.cancelled_at ? new Date(order.cancelled_at) : null,
    isCancelled: cancelled,
    neverPaid: order.status === 'failed',
    cancelBy: null,
    cancelReason: null,
    statusRaw: order.status,
    orderAmountCents: moneyCents(a.total),
    shippingPaidCents: shipping,
    shippingOriginalCents: null,
    shippingSellerDiscountCents: null,
    shippingPlatformDiscountCents: 0,
    currency: a.total.currency,
    orderSource: order.show_id ? 'live' : 'other',
    orderSourceRaw: order.show_id ? 'show' : null,
    providedSessionKey: order.show_id ?? null,
    creatorHandle: null,
    buyerKey: null,
    country: null,
    countryCode: null,
    region: null,
    paymentMethod: null,
    packageId: item.shipment_id ?? null,
  }));
}

/** Chiffres du live : seulement quand Whatnot les a calculés (`GENERATED`) et qu'ils sont remplis. */
function statsOf(a: ShowAnalytics | undefined): ProvidedSession['stats'] {
  if (a?.calculation_status !== 'GENERATED' || a.buyers_count === null) return null;
  return {
    buyers: a.buyers_count ?? 0,
    newBuyers: a.first_time_buyers_count ?? 0,
    returningBuyers: a.returning_buyers_count ?? 0,
    platformEstimateCents: a.estimated_earnings ? moneyCents(a.estimated_earnings) : null,
  };
}

/**
 * Session d'un live (docs/02c §4) : début réel `start_time` des chiffres, à défaut la première commande du
 * live ; fin `ended_at`, à défaut début + `stream_minutes`, à défaut ouverte. Un live sans chiffres ni
 * commande n'a pas de début connu : pas de session.
 */
export function sessionOf(
  show: Show,
  analytics: ShowAnalytics | undefined,
  firstOrderAt: Date | undefined,
): ProvidedSession | null {
  const startsAt = analytics ? new Date(analytics.start_time) : firstOrderAt;
  if (!startsAt) return null;
  const minutes = analytics?.stream_minutes;
  const endsAt = show.ended_at
    ? new Date(show.ended_at)
    : typeof minutes === 'number'
      ? new Date(startsAt.getTime() + minutes * 60_000)
      : null;
  return {
    channel: CHANNEL_ID,
    sessionKey: show.id,
    title: show.title,
    startsAt,
    endsAt,
    stats: statsOf(analytics),
  };
}

const ok = (r: ApiResponse) => r.status >= 200 && r.status < 300;

/** Garde la version la plus récente d'un objet (`updated_at` ISO, puis ordre des réponses). */
function latest<T extends { id: string; updated_at: string | null }>(
  list: readonly T[],
): Map<string, T> {
  const out = new Map<string, T>();
  for (const x of list) {
    const seen = out.get(x.id);
    if (!seen || (x.updated_at ?? '') >= (seen.updated_at ?? '')) out.set(x.id, x);
  }
  return out;
}

export interface MappedResponses {
  orders: Map<string, Order>;
  items: Map<string, OrderItem[]>;
  shows: Map<string, Show>;
  analytics: Map<string, ShowAnalytics>;
  reportTexts: string[];
}

/** Lit et valide les réponses (schémas générés depuis l'OpenAPI) ; une réponse hors schéma arrête tout. */
export function readResponses(responses: readonly ApiResponse[]): MappedResponses {
  const orders: Order[] = [];
  const items = new Map<string, Map<string, OrderItem>>();
  const shows: Show[] = [];
  const analytics = new Map<string, ShowAnalytics>();
  const reportTexts: string[] = [];
  for (const r of responses) {
    if (!ok(r)) continue;
    if (r.request.kind === 'file') {
      if (typeof r.body === 'string') reportTexts.push(r.body);
      continue;
    }
    const which = route(r.request.method, r.request.path);
    if (which === '/orders') orders.push(...PageResponseOrderSchema.parse(r.body).data);
    else if (which === '/orders/{order_id}/items') {
      for (const item of PageResponseOrderItemSchema.parse(r.body).data) {
        const byId = items.get(item.order_id) ?? new Map<string, OrderItem>();
        byId.set(item.id, item);
        items.set(item.order_id, byId);
      }
    } else if (which === '/shows') shows.push(...PageResponseShowSchema.parse(r.body).data);
    else if (which === '/analytics/shows/{show_id}') {
      const a = ShowAnalyticsSchema.parse(r.body);
      analytics.set(a.show_id, a);
    } else if (which === '/reports/{report_id}' || which === '/reports') ReportSchema.parse(r.body);
  }
  return {
    orders: latest(orders),
    items: new Map([...items].map(([k, v]) => [k, [...v.values()]])),
    shows: latest(shows),
    analytics,
    reportTexts,
  };
}

/**
 * Réponses de l'API → modèle commun (docs/02c §4). Une commande dont les lignes n'ont pas été relues dans
 * cette synchronisation n'est pas réémise : sa dernière version reste (fusion, docs/03 §1).
 */
export function mapResponses(responses: readonly ApiResponse[], ctx: ParseContext): AdapterImport {
  const data = readResponses(responses);
  const warnings = new WarningCollector();

  const orderLines: OrderLine[] = [];
  let undated = 0;
  for (const order of data.orders.values()) {
    const items = data.items.get(order.id);
    if (!items?.length) continue;
    // Sans date de création, une commande ne se place ni dans un live ni dans une période.
    if (order.created_at === null) undated += 1;
    else orderLines.push(...orderLinesOf({ ...order, created_at: order.created_at }, items));
  }
  if (undated > 0) {
    warnings.add({
      code: 'order_without_date',
      message: messagesFr.warnings.order_without_date({ orders: undated }),
      details: { orders: String(undated) },
    });
  }

  const firstOrderOfShow = new Map<string, Date>();
  for (const l of orderLines) {
    if (l.providedSessionKey === null) continue;
    const seen = firstOrderOfShow.get(l.providedSessionKey);
    if (!seen || l.createdAt < seen) firstOrderOfShow.set(l.providedSessionKey, l.createdAt);
  }
  const sessions: ProvidedSession[] = [];
  for (const show of data.shows.values()) {
    const s = sessionOf(show, data.analytics.get(show.id), firstOrderOfShow.get(show.id));
    if (s) sessions.push(s);
  }

  const settlementLines: SettlementLine[] = [];
  for (const text of data.reportTexts) {
    const file = readTabularFile('rapport-financier.csv', new TextEncoder().encode(text));
    const table = file.tables[0];
    if (!table) continue;
    const read = readFinancialReport(table, ctx.timeZone);
    settlementLines.push(...read.lines);
    for (const w of read.warnings.list()) warnings.add(w);
  }
  const reportsAsked = responses.filter(
    (r) => r.request.kind === 'api' && r.request.method === 'POST' && ok(r),
  ).length;
  if (reportsAsked > data.reportTexts.length) {
    warnings.add({
      code: 'report_not_ready',
      message: messagesFr.warnings.report_not_ready(),
      details: { asked: String(reportsAsked), received: String(data.reportTexts.length) },
    });
  }

  const orderTimes = [...data.orders.values()].flatMap((o) =>
    o.created_at === null ? [] : [Date.parse(o.created_at)],
  );
  const received = responses.map((r) => r.receivedAt.getTime());
  return {
    orderLines,
    settlementLines,
    statements: [],
    payouts: [],
    sessions,
    listings: listingsOf(orderLines),
    meta: {
      generatedAt: received.length ? new Date(Math.max(...received)) : null,
      rows: orderLines.length + settlementLines.length,
      orders: new Set(orderLines.map((l) => l.orderId)).size,
      // Toutes les commandes depuis la plus ancienne lue sont connues, statut compris (docs/02c §4).
      coversFrom: orderTimes.length ? new Date(Math.min(...orderTimes)) : null,
      coversTo: received.length ? new Date(Math.max(...received)) : null,
      isPartial: false,
      hasCancellations: orderLines.some((l) => l.isCancelled),
      warnings: warnings.list(),
    },
  };
}

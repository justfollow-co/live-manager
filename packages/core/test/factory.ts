import type { ChannelAdapter } from '../src/channels/types';
import type { Listing, OrderLine, SettlementLine } from '../src/model/schemas';
import { SETTLEMENT_FAMILIES } from '../src/model/schemas';
import { catalogSchema, shopSettingsSchema } from '../src/model/settings';
import type { Catalog, ShopSettings } from '../src/model/settings';
import { zonedTimeToInstant } from '../src/values/dates';

export const TZ = 'Europe/Paris';

/** `2026-11-17 21:05` (heure de Paris) → instant. */
export function at(local: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local);
  if (!m) throw new Error(local);
  const n = (i: number) => Number(m[i] ?? 0);
  return zonedTimeToInstant(
    { year: n(1), month: n(2), day: n(3), hour: n(4), minute: n(5), second: n(6) },
    TZ,
  );
}

let seq = 0;

/** Une ligne de commande vraisemblable ; chaque champ peut être remplacé. */
export function line(over: Partial<OrderLine> & { createdAt: Date }): OrderLine {
  seq += 1;
  const qty = over.qty ?? 1;
  const paid = over.linePaidCents ?? 2000 * qty;
  return {
    channel: 'test',
    orderId: `o${seq}`,
    listingKey: 'L1',
    externalSkuId: null,
    sellerSku: 'SKU-1',
    title: 'Pull rayé',
    variation: 'Bleu, M',
    qty,
    unitPriceCents: 2000,
    subtotalBeforeCents: paid,
    platformDiscountCents: 0,
    sellerDiscountCents: 0,
    linePaidCents: paid,
    isGift: false,
    buyFormat: null,
    unitCostHintCents: null,
    paidAt: over.createdAt,
    shippedAt: null,
    deliveredAt: null,
    cancelledAt: null,
    isCancelled: false,
    neverPaid: false,
    cancelBy: null,
    cancelReason: null,
    statusRaw: 'ok',
    orderAmountCents: paid + 499,
    shippingPaidCents: 499,
    shippingOriginalCents: null,
    shippingSellerDiscountCents: null,
    shippingPlatformDiscountCents: 0,
    currency: 'EUR',
    orderSource: 'live',
    orderSourceRaw: 'live',
    providedSessionKey: null,
    creatorHandle: null,
    buyerKey: `b${seq}`,
    country: null,
    countryCode: null,
    region: null,
    paymentMethod: null,
    packageId: null,
    ...over,
  };
}

/** Une ligne de règlement d'une ligne de commande, avec ses familles cohérentes. */
export function settlement(
  l: OrderLine,
  over: Partial<SettlementLine['amounts']> & { total: number },
): SettlementLine {
  const amounts = {
    customerPayment: l.orderAmountCents,
    platformDiscounts: 0,
    customerRefund: 0,
    grossSales: l.subtotalBeforeCents,
    grossSalesRefund: 0,
    netSales: l.linePaidCents,
    shippingNet: 0,
    fees: over.total - l.linePaidCents,
    adjustments: 0,
    commission: 0,
    ads: 0,
    ...over,
  };
  const families = Object.fromEntries(SETTLEMENT_FAMILIES.map((f) => [f, 0])) as Record<
    (typeof SETTLEMENT_FAMILIES)[number],
    number
  >;
  families.payment = amounts.customerPayment;
  families.refunds = amounts.customerRefund;
  families.ads = amounts.ads;
  families.other = over.total - amounts.customerPayment - amounts.customerRefund - amounts.ads;
  return {
    channel: l.channel,
    lineKey: `${l.orderId}|${l.listingKey}|${seq++}`,
    statementId: 's1',
    payoutId: null,
    type: 'order',
    isOrderLine: true,
    orderId: l.orderId,
    listingKey: l.listingKey,
    referenceId: l.orderId,
    adjustmentReason: null,
    settledOn: '2026-11-30',
    orderCreatedOn: null,
    qty: l.qty,
    totalSettlementCents: over.total,
    currency: 'EUR',
    components: {},
    amounts,
    families,
  };
}

export function listingOf(l: OrderLine): Listing {
  return {
    channel: l.channel,
    listingKey: l.listingKey,
    externalSkuId: l.externalSkuId,
    sellerSku: l.sellerSku,
    title: l.title,
    variation: l.variation,
    lastUnitPriceCents: l.unitPriceCents,
    firstSeenAt: l.createdAt,
    lastSeenAt: l.createdAt,
  };
}

/** Second canal synthétique, déclaré seulement dans les tests. */
export const testAdapter: ChannelAdapter = {
  id: 'test',
  label: 'Canal de test',
  hue: 'accent',
  capabilities: {
    sessions: 'detected',
    fees: 'separate_file',
    hasCancellations: true,
    hasPending: true,
    ads: 'manual',
    platformCollectsVat: false,
  },
  fileKinds: [{ id: 'test.orders', role: 'orders', source: 'file' }],
  detect: () => null,
  parse: () => {
    throw new Error('pas de fichier pour le canal de test');
  },
};

export function settingsWith(over: Partial<ShopSettings> = {}): ShopSettings {
  return shopSettingsSchema.parse({
    timeZone: TZ,
    currency: 'EUR',
    vat: { registered: false, rateBps: 2000, purchasePricesIncludeVat: false },
    packagingCostPerOrderCents: 0,
    ...over,
  });
}

export function catalogWith(over: Partial<Catalog> = {}): Catalog {
  return catalogSchema.parse({ variants: [], links: [], refusals: [], ...over });
}

import { fileModified, requireColumns, WarningCollector } from '../../files/columns';
import type { ReaderContext } from '../../files/columns';
import { rowsAsRecords } from '../../files/read';
import type { Table } from '../../files/read';
import { messagesFr } from '../../messages/fr';
import type { Listing, OrderLine } from '../../model/schemas';
import { parseUsDateTime } from '../../values/dates';
import { parseMoney } from '../../values/money';
import { cleanCell, optionalText } from '../../values/text';
import type { AdapterImport, ParseContext } from '../types';
import {
  CANCEL_TYPE,
  CHANNEL_ID,
  CHANNEL_LABEL,
  COUNTRY_CODES,
  ORDER_COLUMNS as C,
  ORDER_SOURCES,
  ORDERS_KIND,
  REQUIRED_ORDER_COLUMNS,
} from './constants';
import { generatedAtFromOrdersFileName } from './file-names';

const RC: ReaderContext = { channelLabel: CHANNEL_LABEL, tutorialId: ORDERS_KIND.id };

/**
 * Export des commandes (CSV, docs/02 §1) → lignes de commande du modèle commun.
 * Une ligne par SKU d'une commande ; les champs de niveau commande sont répétés sur chaque ligne.
 * Les colonnes de données personnelles (nom, téléphone, e-mail, adresse, code postal, message, suivi)
 * ne sont jamais lues (CLAUDE.md, règle 4).
 */
export function parseOrders(table: Table, fileName: string, ctx: ParseContext): AdapterImport {
  requireColumns(table, REQUIRED_ORDER_COLUMNS, RC);
  const warnings = new WarningCollector();
  // Variante d'en-tête (docs/02 §1.5) : `State` contient le pays, `Country` la région.
  const altGeo = !table.header.includes(C.region) && table.header.includes(C.state);

  const lines: OrderLine[] = rowsAsRecords(table).map((r, i) => {
    const row = i + 2; // ligne 1 = en-têtes
    const money = (column: string): { cents: number; currency: string | null } | null => {
      if (!(column in r)) return null;
      const m = parseMoney(r[column]);
      if (m === undefined) {
        warnings.unreadableValue(column, row);
        return null;
      }
      return m;
    };
    const cents = (column: string): number => money(column)?.cents ?? 0;
    const date = (column: string): Date | null => {
      if (!(column in r)) return null;
      const d = parseUsDateTime(r[column], ctx.timeZone);
      if (d === undefined) {
        warnings.unreadableValue(column, row);
        return null;
      }
      return d;
    };

    const orderId = cleanCell(r[C.orderId]);
    const skuId = cleanCell(r[C.skuId]);
    // Identifiants abîmés par un tableur (`5.77E+17`) ou absents : le fichier a été modifié.
    if (!/^\d+$/.test(orderId) || !/^\d+$/.test(skuId)) {
      throw fileModified(RC, {
        column: !/^\d+$/.test(orderId) ? C.orderId : C.skuId,
        row: String(row),
      });
    }
    const createdAt = parseUsDateTime(r[C.createdTime], ctx.timeZone);
    if (!createdAt) throw fileModified(RC, { column: C.createdTime, row: String(row) });
    const qtyText = cleanCell(r[C.quantity]);
    if (!/^\d+$/.test(qtyText)) throw fileModified(RC, { column: C.quantity, row: String(row) });

    const subtotalBefore = money(C.subtotalBefore);
    const linePaid = money(C.linePaid);
    const orderAmount = money(C.orderAmount);
    const cancelledAt = date(C.cancelledTime);
    const paidAt = date(C.paidTime);
    const isCancelled = cleanCell(r[C.cancelType]) === CANCEL_TYPE || cancelledAt !== null;
    const sourceRaw = optionalText(r[C.orderChannel]);
    const country = optionalText(altGeo ? r[C.state] : r[C.country]);
    const handle = optionalText(r[C.buyerUsername]);

    return {
      channel: CHANNEL_ID,
      orderId,
      listingKey: skuId,
      externalSkuId: skuId,
      sellerSku: optionalText(r[C.sellerSku]),
      title: cleanCell(r[C.productName]),
      variation: optionalText(r[C.variation]),
      qty: Number(qtyText),
      unitPriceCents: money(C.unitPrice)?.cents ?? null,
      subtotalBeforeCents: subtotalBefore?.cents ?? 0,
      platformDiscountCents: cents(C.platformDiscount),
      sellerDiscountCents: cents(C.sellerDiscount),
      linePaidCents: linePaid?.cents ?? 0,
      // Cadeau = ligne à 0 € avant remise (docs/02 §1.4, docs/03 §2).
      isGift: (subtotalBefore?.cents ?? 0) === 0,
      buyFormat: null,
      unitCostHintCents: null,
      createdAt,
      paidAt,
      shippedAt: date(C.shippedTime),
      deliveredAt: date(C.deliveredTime),
      cancelledAt,
      isCancelled,
      neverPaid: isCancelled && paidAt === null,
      cancelBy: optionalText(r[C.cancelBy]),
      cancelReason: optionalText(r[C.cancelReason]),
      statusRaw: cleanCell(r[C.status]),
      orderAmountCents: orderAmount?.cents ?? 0,
      shippingPaidCents: cents(C.shippingPaid),
      shippingOriginalCents: money(C.shippingOriginal)?.cents ?? null,
      shippingSellerDiscountCents: money(C.shippingSellerDiscount)?.cents ?? null,
      shippingPlatformDiscountCents: cents(C.shippingPlatformDiscount),
      currency: orderAmount?.currency ?? linePaid?.currency ?? null,
      orderSource: sourceRaw === null ? 'unknown' : (ORDER_SOURCES[sourceRaw] ?? 'other'),
      orderSourceRaw: sourceRaw,
      providedSessionKey: null,
      creatorHandle: optionalText(r[C.creatorHandle]),
      buyerKey: handle === null ? null : ctx.buyerKey(CHANNEL_ID, handle),
      country,
      countryCode: country === null ? null : (COUNTRY_CODES[country] ?? null),
      region: optionalText(altGeo ? r[C.country] : r[C.region]),
      paymentMethod: optionalText(r[C.paymentMethod]),
      packageId: optionalText(r[C.packageId]),
    };
  });

  const statuses = new Set(lines.map((l) => l.statusRaw));
  const isPartial = lines.length > 0 && statuses.size === 1;
  if (isPartial) {
    warnings.add({
      code: 'partial_export',
      message: messagesFr.warnings.partial_export(),
      details: { status: [...statuses][0] ?? '' },
    });
  }
  // Pays au nom inconnu : libellé gardé, sans code pays, et signalé (un avertissement par nom).
  const unknownCountries = new Map<string, Set<string>>();
  for (const l of lines) {
    if (l.country === null || l.countryCode !== null) continue;
    const orders = unknownCountries.get(l.country) ?? new Set<string>();
    orders.add(l.orderId);
    unknownCountries.set(l.country, orders);
  }
  for (const [name, orders] of unknownCountries) {
    warnings.add({
      code: 'unknown_country',
      message: messagesFr.warnings.unknown_country({ name, orders: orders.size }),
      details: { name, orders: String(orders.size) },
    });
  }
  const times = lines.map((l) => l.createdAt.getTime());

  return {
    orderLines: lines,
    settlementLines: [],
    statements: [],
    payouts: [],
    sessions: [],
    listings: listingsOf(lines),
    meta: {
      generatedAt: generatedAtFromOrdersFileName(fileName, ctx.timeZone),
      rows: lines.length,
      orders: new Set(lines.map((l) => l.orderId)).size,
      coversFrom: times.length ? new Date(Math.min(...times)) : null,
      coversTo: times.length ? new Date(Math.max(...times)) : null,
      isPartial,
      hasCancellations: lines.some((l) => l.isCancelled),
      warnings: warnings.list(),
    },
  };
}

/** Une fiche par `SKU ID` ; titre, référence et prix affiché de la vente la plus récente. */
function listingsOf(lines: readonly OrderLine[]): Listing[] {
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

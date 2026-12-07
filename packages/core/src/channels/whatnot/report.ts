import { requireColumns, WarningCollector } from '../../files/columns';
import type { ReaderContext } from '../../files/columns';
import { rowsAsRecords } from '../../files/read';
import type { Table } from '../../files/read';
import { SETTLEMENT_FAMILIES } from '../../model/schemas';
import type { SettlementAmounts, SettlementFamily, SettlementLine } from '../../model/schemas';
import { localDateInTimeZone } from '../../values/dates';
import { parseMoney } from '../../values/money';
import { cleanCell, optionalText } from '../../values/text';
import {
  CHANNEL_ID,
  CHANNEL_LABEL,
  EPOCH_SENTINEL,
  REPORT_AMOUNT_COLUMNS,
  REPORT_COLUMNS as R,
  REPORT_KIND,
  REQUIRED_REPORT_COLUMNS,
  TRANSACTION as T,
} from './constants';

const RC: ReaderContext = { channelLabel: CHANNEL_LABEL, tutorialId: REPORT_KIND.id };

/** `YYYY-MM-DD HH:MM:SS[.ffffff]`, en UTC sans fuseau (docs/02c §3). `undefined` si illisible. */
export function parseReportDateTime(value: string): Date | null | undefined {
  const s = value.trim();
  if (s === '') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?$/.exec(s);
  if (!m) return undefined;
  const [, y, mo, d, h, mi, se, frac = ''] = m;
  const ms = Number(frac.slice(0, 3).padEnd(3, '0'));
  const date = new Date(
    Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(se), ms),
  );
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export interface ReportRead {
  lines: SettlementLine[];
  warnings: WarningCollector;
  /** Première et dernière fin de transaction lues. */
  from: Date | null;
  to: Date | null;
}

/** Ce qui est classé par type de transaction ; le reste du montant va dans `other` (docs/03 §12.2). */
interface Classified {
  amounts: SettlementAmounts;
  families: Partial<Record<SettlementFamily, number>>;
}

function zeroAmounts(): SettlementAmounts {
  return {
    customerPayment: 0,
    platformDiscounts: 0,
    customerRefund: 0,
    grossSales: 0,
    grossSalesRefund: 0,
    netSales: 0,
    shippingNet: 0,
    fees: 0,
    adjustments: 0,
    commission: 0,
    ads: 0,
  };
}

/**
 * Classement d'une transaction (docs/02c §4). Frais du rapport positifs, à soustraire ; seul le montant est
 * signé. Vérifié sur `ORDER_EARNINGS` et `TIP` ; les autres types ne sont pas encore observés : leur montant
 * signé est pris tel quel dans sa famille.
 */
function classify(type: string, total: number, c: Readonly<Record<string, number>>): Classified {
  const a = zeroAmounts();
  const get = (k: string) => c[k] ?? 0;
  switch (type) {
    case T.earnings: {
      const price = get(R.postCouponPrice);
      const commission = get(R.commissionFee);
      const processing = get(R.processingFee);
      const feeTaxes = get(R.commissionTax) + get(R.processingFeeTax);
      const shipping = get(R.shippingCharge);
      a.customerPayment = price;
      a.grossSales = price;
      a.netSales = price;
      a.commission = -commission;
      a.fees = -(commission + processing + feeTaxes);
      a.shippingNet = -shipping;
      // Écart éventuel au montant (non observé : identité vérifiée sur 228 lignes) : en ajustement.
      a.adjustments = total - (a.netSales + a.fees + a.shippingNet);
      return {
        amounts: a,
        families: {
          payment: price,
          commission: -commission,
          payment_fees: -processing,
          fee_taxes: -feeTaxes,
          shipping: -shipping,
        },
      };
    }
    case T.refund:
    case T.appealedRefund:
      a.customerRefund = total;
      a.grossSalesRefund = total;
      a.netSales = total;
      return { amounts: a, families: { refunds: total } };
    case T.refundShipping:
    case T.appealedRefundShipping:
      a.customerRefund = total;
      a.shippingNet = total;
      return { amounts: a, families: { refunds: total } };
    case T.shippingCharge:
    case T.carrierAdjustment:
    case T.carrierAdjustmentRefund:
      a.shippingNet = total;
      return { amounts: a, families: { shipping: total } };
    default:
      // Pourboire et tout type inconnu : revenu ou charge hors article, jamais à la trappe.
      a.adjustments = total;
      return { amounts: a, families: {} };
  }
}

function allFamilies(
  named: Partial<Record<SettlementFamily, number>>,
  other: number,
): Record<SettlementFamily, number> {
  const out = Object.fromEntries(SETTLEMENT_FAMILIES.map((f) => [f, named[f] ?? 0])) as Record<
    SettlementFamily,
    number
  >;
  out.other = other;
  return out;
}

/**
 * Rapport financier Whatnot (CSV, docs/02c §3) → lignes de règlement. Une ligne par transaction, clé
 * `ledger_transaction_id`. Les lignes d'une commande n'ont pas de fiche : le rapport n'en porte pas
 * l'identifiant ; le moteur la retrouve quand la commande n'a qu'une fiche (docs/03 §12.1).
 */
export function readFinancialReport(table: Table, timeZone: string): ReportRead {
  requireColumns(table, REQUIRED_REPORT_COLUMNS, RC);
  const warnings = new WarningCollector();
  const header = new Set(table.header);
  const amountColumns = REPORT_AMOUNT_COLUMNS.filter((c) => header.has(c));
  let from: Date | null = null;
  let to: Date | null = null;
  const lines: SettlementLine[] = [];

  rowsAsRecords(table).forEach((r, i) => {
    const row = i + 2;
    const lineKey = optionalText(r[R.ledgerId]);
    if (lineKey === null) {
      warnings.unreadableValue(R.ledgerId, row);
      return;
    }
    const completedAt = parseReportDateTime(cleanCell(r[R.completedAt]));
    if (completedAt === undefined) warnings.unreadableValue(R.completedAt, row);
    const placedRaw = cleanCell(r[R.placedAt]);
    const placedAt = placedRaw.startsWith(EPOCH_SENTINEL) ? null : parseReportDateTime(placedRaw);
    if (placedAt === undefined) warnings.unreadableValue(R.placedAt, row);

    const components: Record<string, number> = {};
    for (const col of amountColumns) {
      const m = parseMoney(r[col]);
      if (m === undefined) warnings.unreadableValue(col, row);
      else components[col] = m?.cents ?? 0;
    }
    const total = components[R.amount] ?? 0;
    const type = cleanCell(r[R.type]);
    const { amounts, families } = classify(type, total, components);
    const named = Object.values(families).reduce((s, v) => s + v, 0);
    const orderId = optionalText(r[R.orderId]);
    const qty = Number(cleanCell(r[R.quantity]) || '0');
    if (!Number.isInteger(qty)) warnings.unreadableValue(R.quantity, row);

    if (completedAt) {
      if (from === null || completedAt < from) from = completedAt;
      if (to === null || completedAt > to) to = completedAt;
    }
    lines.push({
      channel: CHANNEL_ID,
      lineKey,
      statementId: null,
      payoutId: null,
      type: type.toLowerCase(),
      isOrderLine: orderId !== null,
      orderId,
      listingKey: null,
      referenceId: orderId ?? optionalText(r[R.livestreamId]),
      adjustmentReason: null,
      settledOn: completedAt ? localDateInTimeZone(completedAt, timeZone) : null,
      orderCreatedOn: placedAt ? localDateInTimeZone(placedAt, timeZone) : null,
      qty: Number.isInteger(qty) ? qty : 0,
      totalSettlementCents: total,
      currency: optionalText(r[R.currency]),
      components,
      amounts,
      families: allFamilies(families, total - named),
    });
  });
  return { lines, warnings, from, to };
}

import { requireColumns, requireSheet, WarningCollector } from '../../files/columns';
import type { ReaderContext } from '../../files/columns';
import { rowsAsRecords } from '../../files/read';
import type { ParsedFile } from '../../files/read';
import type {
  Payout,
  SettlementAmounts,
  SettlementFamily,
  SettlementLine,
  Statement,
} from '../../model/schemas';
import { parseSlashDate, startOfLocalDate } from '../../values/dates';
import type { LocalDate } from '../../values/dates';
import { parseMoney } from '../../values/money';
import { cleanCell, optionalText } from '../../values/text';
import type { AdapterImport, ParseContext } from '../types';
import {
  CHANNEL_ID,
  CHANNEL_LABEL,
  FINANCE_COLUMNS as F,
  FINANCE_KIND,
  FINANCE_NON_AMOUNT_COLUMNS,
  FINANCE_ORDER_TYPE,
  FINANCE_SHEETS,
  PAYOUT_PAID_STATUS,
  REQUIRED_FINANCE_COLUMNS,
  REQUIRED_PAYMENT_COLUMNS,
  REQUIRED_STATEMENT_COLUMNS,
} from './constants';
import { generatedAtFromFinanceFileName } from './file-names';

const RC: ReaderContext = { channelLabel: CHANNEL_LABEL, tutorialId: FINANCE_KIND.id };

/**
 * Export des finances (XLSX, docs/02 §2) → lignes de règlement, relevés et versements.
 * Toutes les cellules sont du texte ; montants à point décimal sans devise ; absence = `/`.
 * Le compte bancaire (`Bank account`) n'est jamais lu.
 */
export function parseFinance(file: ParsedFile, ctx: ParseContext): AdapterImport {
  const detailsTable = requireSheet(file.tables, FINANCE_SHEETS.details, RC);
  const statementsTable = requireSheet(file.tables, FINANCE_SHEETS.statements, RC);
  const paymentsTable = requireSheet(file.tables, FINANCE_SHEETS.payments, RC);
  requireColumns(detailsTable, REQUIRED_FINANCE_COLUMNS, RC);
  requireColumns(statementsTable, REQUIRED_STATEMENT_COLUMNS, RC);
  requireColumns(paymentsTable, REQUIRED_PAYMENT_COLUMNS, RC);
  const warnings = new WarningCollector();

  const amount = (value: unknown, column: string, row: number, sheet: string): number => {
    const m = parseMoney(value);
    if (m === undefined) {
      warnings.unreadableValue(`${sheet} › ${column}`, row);
      return 0;
    }
    return m?.cents ?? 0;
  };
  const localDate = (
    value: unknown,
    column: string,
    row: number,
    sheet: string,
  ): LocalDate | null => {
    const d = parseSlashDate(value);
    if (d === undefined) {
      warnings.unreadableValue(`${sheet} › ${column}`, row);
      return null;
    }
    return d;
  };

  const amountColumns = detailsTable.header.filter(
    (h) => h !== '' && !FINANCE_NON_AMOUNT_COLUMNS.has(h),
  );

  const settlementLines: SettlementLine[] = rowsAsRecords(detailsTable).map((r, i) => {
    const row = i + 2;
    const sheet = FINANCE_SHEETS.details;
    const type = cleanCell(r[F.type]);
    const isOrderLine = type === FINANCE_ORDER_TYPE;
    const statementId = optionalText(r[F.statementId]);
    const referenceId = optionalText(r[F.referenceId]);
    const skuId = optionalText(r[F.skuId]);
    const adjustmentReason = optionalText(r[F.adjustmentReason]);
    const components: Record<string, number> = {};
    for (const column of amountColumns) {
      const m = parseMoney(r[column]);
      if (m) components[column] = m.cents; // colonne inconnue non numérique : ignorée
    }
    const qtyText = cleanCell(r[F.quantity]);
    const qty = /^-?\d+$/.test(qtyText) ? Number(qtyText) : 0;
    if (qtyText !== '' && qtyText !== '/' && !/^-?\d+$/.test(qtyText)) {
      warnings.unreadableValue(`${sheet} › ${F.quantity}`, row);
    }
    const totalSettlementCents = amount(r[F.totalSettlement], F.totalSettlement, row, sheet);
    return {
      channel: CHANNEL_ID,
      // Clé de dédoublonnage entre deux exports qui se chevauchent (docs/02 §2.2, docs/03 §1.2).
      lineKey: [statementId, type, referenceId, skuId, adjustmentReason]
        .map((v) => v ?? '')
        .join('|'),
      statementId,
      payoutId: optionalText(r[F.paymentId]),
      type,
      isOrderLine,
      orderId: isOrderLine ? referenceId : null,
      listingKey: skuId,
      referenceId,
      adjustmentReason,
      settledOn: localDate(r[F.statementDate], F.statementDate, row, sheet),
      orderCreatedOn: localDate(r[F.orderCreatedDate], F.orderCreatedDate, row, sheet),
      qty,
      totalSettlementCents,
      currency: optionalText(r[F.currency]),
      components,
      ...amountsAndFamilies(components, totalSettlementCents),
    };
  });

  const statements: Statement[] = rowsAsRecords(statementsTable).flatMap((r, i) => {
    const statementId = optionalText(r['Statement ID']);
    if (statementId === null) return [];
    const row = i + 2;
    const sheet = FINANCE_SHEETS.statements;
    return [
      {
        channel: CHANNEL_ID,
        statementId,
        statementOn: localDate(r['Statement date'], 'Statement date', row, sheet),
        payoutId: optionalText(r['Payment ID']),
        status: optionalText(r['Status']),
        totalCents: amount(r['Total settlement amount'], 'Total settlement amount', row, sheet),
      },
    ];
  });

  const payouts: Payout[] = rowsAsRecords(paymentsTable).flatMap((r, i) => {
    const payoutId = optionalText(r['Payment ID']);
    if (payoutId === null) return [];
    const row = i + 2;
    const sheet = FINANCE_SHEETS.payments;
    const status = optionalText(r['Status']);
    return [
      {
        channel: CHANNEL_ID,
        payoutId,
        initiatedOn: localDate(r['Payment initiation date'], 'Payment initiation date', row, sheet),
        completedOn: localDate(r['Payment completion date'], 'Payment completion date', row, sheet),
        status,
        isPaid: status === PAYOUT_PAID_STATUS,
        amountCents: amount(r['Payment amount'], 'Payment amount', row, sheet),
      },
    ];
  });

  const dates = [
    ...settlementLines.map((l) => l.settledOn),
    ...statements.map((s) => s.statementOn),
  ].filter((d): d is LocalDate => d !== null);
  dates.sort();
  const first = dates[0];
  const last = dates[dates.length - 1];

  return {
    orderLines: [],
    settlementLines,
    statements,
    payouts,
    sessions: [],
    listings: [],
    meta: {
      generatedAt: generatedAtFromFinanceFileName(file.name),
      rows: settlementLines.length,
      orders: new Set(settlementLines.flatMap((l) => (l.orderId ? [l.orderId] : []))).size,
      coversFrom: first ? startOfLocalDate(first, ctx.timeZone) : null,
      coversTo: last ? startOfLocalDate(last, ctx.timeZone) : null,
      isPartial: false,
      hasCancellations: false,
      warnings: warnings.list(),
    },
  };
}

/**
 * Montants communs et familles d'une ligne (docs/03 §6.1, §12.2), d'après docs/02 §2.2 :
 * règlement = ventes nettes + `Shipping` + `Fees` + ajustements, et paiement de la cliente port compris.
 * Expédition = `Shipping` moins le port payé (déjà dans le paiement) et le port remboursé (déjà dans le
 * remboursement). Publicité = `GMV Max ad fee`, sortie des frais. « Autres » = le reste : frais non nommés (éco-participation, Smart Promotion, affiliation…),
 * ajustements, et tout poste inconnu. La somme des familles égale toujours le règlement.
 */
function amountsAndFamilies(
  c: Readonly<Record<string, number>>,
  total: number,
): { amounts: SettlementAmounts; families: Record<SettlementFamily, number> } {
  const v = (column: string) => c[column] ?? 0;
  const amounts: SettlementAmounts = {
    customerPayment: v(F.customerPayment),
    platformDiscounts: v(F.platformDiscounts),
    customerRefund: v(F.customerRefund),
    grossSales: v(F.grossSales),
    grossSalesRefund: v(F.grossSalesRefund),
    netSales: v(F.netSales),
    shippingNet: v(F.shipping),
    fees: v(F.fees),
    adjustments: v(F.adjustments),
    commission: v(F.commission),
    ads: v(F.adsFee),
  };
  const named = {
    payment: amounts.customerPayment,
    platform_support: amounts.platformDiscounts + v(F.platformDiscountsRefund),
    refunds: amounts.customerRefund,
    commission: amounts.commission,
    payment_fees: 0,
    shipping: amounts.shippingNet - v(F.customerShippingFee) - v(F.refundedCustomerShippingFee),
    fee_taxes: v(F.smartPromotionFeeTax),
    ads: amounts.ads,
  };
  const sum = Object.values(named).reduce((s, x) => s + x, 0);
  return { amounts, families: { ...named, other: total - sum } };
}

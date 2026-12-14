import type { FileProbe } from '../../files/read';
import type { ChannelAdapter, FileKind } from '../types';
import {
  CHANNEL_ID,
  CHANNEL_LABEL,
  FINANCE_COLUMNS,
  FINANCE_KIND,
  FINANCE_SHEETS,
  ORDER_SIGNATURE,
  ORDERS_KIND,
} from './constants';
import { parseFinance } from './finance';
import { parseOrders } from './orders';

/** Assez d'en-têtes caractéristiques pour reconnaître le fichier, même s'il en manque un (erreur nommée ensuite). */
const MIN_SIGNATURE_MATCHES = 4;

function detect(probe: FileProbe): FileKind | null {
  if (probe.format === 'csv') {
    const header = new Set(probe.sheets[0]?.header ?? []);
    const matches = ORDER_SIGNATURE.filter((h) => header.has(h)).length;
    return matches >= MIN_SIGNATURE_MATCHES ? ORDERS_KIND : null;
  }
  const names = new Set(probe.sheets.map((s) => s.name));
  const details = probe.sheets.find((s) => s.name === FINANCE_SHEETS.details);
  const hasFinanceColumns =
    details !== undefined &&
    [
      FINANCE_COLUMNS.statementId,
      FINANCE_COLUMNS.referenceId,
      FINANCE_COLUMNS.totalSettlement,
    ].some((c) => details.header.includes(c));
  const hasFinanceSheets =
    names.has(FINANCE_SHEETS.statements) && names.has(FINANCE_SHEETS.payments);
  return hasFinanceColumns || (details !== undefined && hasFinanceSheets) ? FINANCE_KIND : null;
}

/** Adaptateur TikTok Shop : par fichiers, export des commandes (CSV) et export des finances (XLSX). */
export const tiktokShopAdapter: ChannelAdapter = {
  id: CHANNEL_ID,
  label: CHANNEL_LABEL,
  hue: 'accent',
  capabilities: {
    sessions: 'detected',
    fees: 'separate_file',
    hasCancellations: true,
    hasPending: true,
    ads: 'manual',
    platformCollectsVat: 'unknown',
  },
  fileKinds: [ORDERS_KIND, FINANCE_KIND],
  detect,
  parse(file, kind, ctx) {
    if (kind.id === ORDERS_KIND.id) {
      const table = file.tables[0];
      if (!table) throw new Error('CSV sans tableau');
      return parseOrders(table, file.name, ctx);
    }
    return parseFinance(file, ctx);
  },
};

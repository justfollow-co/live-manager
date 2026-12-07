import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { importFile } from '../src/engine/import';
import { ImportError } from '../src/errors';
import { ctx, fixtureBytes, settings } from './helpers';

const ORDERS = settings._fixture_files.orders[1] ?? '';
const enc = new TextEncoder();

async function failure(name: string, bytes: Uint8Array, context = ctx): Promise<ImportError> {
  try {
    await importFile(name, bytes, context);
  } catch (e) {
    if (e instanceof ImportError) return e;
    throw e;
  }
  throw new Error('import accepté alors qu’il devait échouer');
}

/** L'export des commandes de test, transformé (colonne retirée, valeur abîmée…). */
function ordersCsv(transform: (rows: string[][]) => string[][]): Uint8Array {
  const text = new TextDecoder().decode(fixtureBytes(ORDERS));
  const rows = Papa.parse<string[]>(text, { skipEmptyLines: true }).data;
  return enc.encode(Papa.unparse(transform(rows)));
}

function dropColumn(column: string) {
  return (rows: string[][]) => {
    const i = rows[0]?.indexOf(column) ?? -1;
    return rows.map((r) => r.filter((_, j) => j !== i));
  };
}

function workbook(sheets: Record<string, string[][]>): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  }
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

const DETAILS_HEADER = [
  'Statement date',
  'Statement ID',
  'Payment ID',
  'Status',
  'Type',
  'Order/adjustment ID',
  'SKU ID',
  'Quantity',
  'Total settlement amount',
  'Net sales',
  'Subtotal before discounts',
  'Refund subtotal before seller discounts',
  'Shipping',
  'Customer shipping fee',
  'Fees',
  'TikTok Shop commission fee',
  'Adjustment amount',
  'Customer payment',
  'Customer refund',
  'Platform discounts',
  'Platform discounts refund',
];

describe('erreurs : un message clair en français et le bon tutoriel', () => {
  it('fichier d’un type inconnu', async () => {
    const e = await failure('photo.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    expect(e.code).toBe('unrecognized_file');
    expect(e.message).toBe('On ne reconnaît pas ce fichier.');
  });

  it('CSV qui n’est pas un export connu', async () => {
    const e = await failure('clients.csv', enc.encode('nom,prix\nrobe,12\n'));
    expect(e.code).toBe('unrecognized_file');
    expect(e.message).toBe('On ne reconnaît pas ce fichier.');
  });

  it('fichier vide', async () => {
    for (const bytes of [new Uint8Array(), enc.encode('\n\n  \n')]) {
      const e = await failure('Toutes commande.csv', bytes);
      expect(e.code).toBe('empty_file');
      expect(e.message).toBe('Ce fichier est vide.');
    }
  });

  it('colonne obligatoire absente dans l’export des commandes', async () => {
    const e = await failure('Toutes commande.csv', ordersCsv(dropColumn('Order Amount')));
    expect(e.code).toBe('missing_column');
    expect(e.message).toBe(
      'TikTok Shop a peut-être changé son fichier. Il manque la colonne “Order Amount”.',
    );
    expect(e.tutorialId).toBe('tiktok_shop.orders');
  });

  it('même sans « Order ID », le fichier est reconnu et la colonne nommée', async () => {
    const e = await failure('Toutes commande.csv', ordersCsv(dropColumn('Order ID')));
    expect(e.code).toBe('missing_column');
    expect(e.details.column).toBe('Order ID');
  });

  it('colonne obligatoire absente dans l’export des finances', async () => {
    const header = DETAILS_HEADER.filter((h) => h !== 'Total settlement amount');
    const bytes = workbook({
      'Order details': [header],
      Statements: [['Statement date', 'Statement ID', 'Total settlement amount']],
      Payments: [['Payment ID', 'Payment amount', 'Status']],
    });
    const e = await failure('income.xlsx', bytes);
    expect(e.code).toBe('missing_column');
    expect(e.message).toBe(
      'TikTok Shop a peut-être changé son fichier. Il manque la colonne “Total settlement amount”.',
    );
    expect(e.tutorialId).toBe('tiktok_shop.finance');
  });

  it('feuille absente dans l’export des finances', async () => {
    const e = await failure('income.xlsx', workbook({ 'Order details': [DETAILS_HEADER] }));
    expect(e.code).toBe('missing_sheet');
    expect(e.message).toBe(
      'TikTok Shop a peut-être changé son fichier. Il manque la feuille “Statements”.',
    );
    expect(e.tutorialId).toBe('tiktok_shop.finance');
  });

  it('classeur illisible', async () => {
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6]);
    const e = await failure('income.xlsx', bytes);
    expect(e.code).toBe('unreadable_file');
    expect(e.message).toBe(
      'Ce fichier ne s’ouvre pas. Télécharge-le à nouveau et dépose-le sans l’ouvrir.',
    );
  });

  it('fichier ré-enregistré dans un tableur (identifiant abîmé)', async () => {
    const bytes = ordersCsv((rows) =>
      rows.map((r, i) => (i === 1 ? ['5.77E+17', ...r.slice(1)] : r)),
    );
    const e = await failure('Toutes commande.csv', bytes);
    expect(e.code).toBe('file_modified');
    expect(e.message).toBe(
      'Ce fichier a été modifié. Télécharge-le à nouveau et dépose-le sans l’ouvrir.',
    );
    expect(e.tutorialId).toBe('tiktok_shop.orders');
  });

  it('fuseau de la boutique invalide', async () => {
    const e = await failure(ORDERS, fixtureBytes(ORDERS), { ...ctx, timeZone: 'Mars/Olympus' });
    expect(e.code).toBe('invalid_context');
    expect(e.message).toBe('Réglage de la boutique invalide.');
  });

  it('une valeur illisible dans une colonne facultative est ignorée et signalée, sans plantage', async () => {
    const bytes = ordersCsv((rows) => {
      const col = rows[0]?.indexOf('Paid Time') ?? -1;
      return rows.map((r, i) =>
        i === 1 || i === 2 ? r.map((v, j) => (j === col ? 'hier' : v)) : r,
      );
    });
    const imp = await importFile('Toutes commande.csv', bytes, ctx);
    const w = imp.meta.warnings.find((x) => x.code === 'unreadable_value');
    expect(w?.message).toBe(
      '2 valeurs illisibles dans la colonne “Paid Time” (première : ligne 2) : ignorées.',
    );
  });

  it('un pays au nom inconnu garde son libellé, sans code, et compte dans les avertissements', async () => {
    const bytes = ordersCsv((rows) => {
      const col = rows[0]?.indexOf('Country') ?? -1;
      const id = rows[0]?.indexOf('Order ID') ?? -1;
      const first = rows[1]?.[id];
      return rows.map((r, i) =>
        i > 0 && r[id] === first ? r.map((v, j) => (j === col ? 'Atlantide' : v)) : r,
      );
    });
    const imp = await importFile('Toutes commande.csv', bytes, ctx);
    const line = imp.orderLines.find((l) => l.country === 'Atlantide');
    expect(line?.countryCode).toBeNull();
    const w = imp.meta.warnings.filter((x) => x.code === 'unknown_country');
    expect(w.map((x) => x.message)).toEqual([
      'Pays non reconnu : “Atlantide” (1 commande). Gardé tel quel, sans code pays.',
    ]);
  });

  it('les exports de test n’ont aucun pays inconnu', async () => {
    const imp = await importFile(ORDERS, fixtureBytes(ORDERS), ctx);
    expect(imp.meta.warnings.filter((x) => x.code === 'unknown_country')).toEqual([]);
  });
});

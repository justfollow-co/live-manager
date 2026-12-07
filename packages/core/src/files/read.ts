import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { ImportError } from '../errors';
import { messagesFr } from '../messages/fr';
import { cleanCell } from '../values/text';

/** Un tableau lu dans un fichier : en-têtes nettoyés et lignes de texte brut (non nettoyées). */
export interface Table {
  name: string;
  header: string[];
  rows: string[][];
}

export type FileFormat = 'csv' | 'xlsx';

/** Fichier lu, prêt pour la détection et la lecture par un adaptateur. */
export interface ParsedFile {
  name: string;
  format: FileFormat;
  /** Feuilles dans l'ordre du classeur ; un CSV a une seule feuille. */
  tables: Table[];
}

/** Ce qu'un adaptateur voit pour reconnaître un fichier : nom, format, noms de feuilles et en-têtes. */
export interface FileProbe {
  name: string;
  format: FileFormat;
  sheets: { name: string; header: string[] }[];
}

const XLSX_SIGNATURE = [0x50, 0x4b, 0x03, 0x04]; // archive ZIP

function formatOf(name: string, bytes: Uint8Array): FileFormat | null {
  const lower = name.toLowerCase();
  const isZip = XLSX_SIGNATURE.every((b, i) => bytes[i] === b);
  if (lower.endsWith('.xlsx') || isZip) return 'xlsx';
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) return 'csv';
  return null;
}

function toTable(name: string, matrix: unknown[][]): Table {
  const [headerRow = [], ...body] = matrix;
  const header = headerRow.map((c) => cleanCell(c));
  const rows = body
    .map((r) => r.map((c) => (c === null || c === undefined ? '' : String(c))))
    .filter((r) => r.some((c) => cleanCell(c) !== ''));
  return { name, header, rows };
}

function readCsv(name: string, bytes: Uint8Array): Table {
  // TextDecoder retire le BOM UTF-8 des exports (docs/02 §1.1).
  const text = new TextDecoder('utf-8').decode(bytes);
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' });
  return toTable(name, parsed.data);
}

function readXlsx(name: string, bytes: Uint8Array): Table[] {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, { type: 'array', dense: true, cellDates: false });
  } catch {
    throw new ImportError('unreadable_file', messagesFr.errors.unreadable_file(), {
      details: { file: name },
    });
  }
  return workbook.SheetNames.map((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const matrix = sheet
      ? XLSX.utils.sheet_to_json<unknown[]>(sheet, {
          header: 1,
          raw: false,
          defval: '',
          blankrows: false,
        })
      : [];
    return toTable(sheetName, matrix);
  });
}

/**
 * Lit un fichier déposé (dans le navigateur ou sur le serveur) en tableaux de texte.
 * Ne connaît aucun canal. Fichier ni CSV ni XLSX : « On ne reconnaît pas ce fichier. »
 */
export function readTabularFile(name: string, bytes: Uint8Array): ParsedFile {
  if (bytes.length === 0) {
    throw new ImportError('empty_file', messagesFr.errors.empty_file(), {
      details: { file: name },
    });
  }
  const format = formatOf(name, bytes);
  if (format === null) {
    throw new ImportError('unrecognized_file', messagesFr.errors.unrecognized_file(), {
      details: { file: name },
    });
  }
  const tables = format === 'csv' ? [readCsv(name, bytes)] : readXlsx(name, bytes);
  if (tables.every((t) => t.header.every((h) => h === ''))) {
    throw new ImportError('empty_file', messagesFr.errors.empty_file(), {
      details: { file: name },
    });
  }
  return { name, format, tables };
}

export function probeOf(file: ParsedFile): FileProbe {
  return {
    name: file.name,
    format: file.format,
    sheets: file.tables.map((t) => ({ name: t.name, header: t.header })),
  };
}

/** Lignes d'un tableau indexées par nom de colonne. Les colonnes sans en-tête sont ignorées (docs/02 §2.2). */
export function rowsAsRecords(table: Table): Record<string, string>[] {
  return table.rows.map((row) => {
    const record: Record<string, string> = {};
    table.header.forEach((h, i) => {
      if (h !== '' && !(h in record)) record[h] = row[i] ?? '';
    });
    return record;
  });
}

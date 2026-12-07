import { ImportError } from '../errors';
import { messagesFr } from '../messages/fr';
import type { ImportWarning } from '../model/schemas';
import type { Table } from './read';

/** Contexte d'erreur d'un lecteur : libellé du canal et tutoriel à afficher. */
export interface ReaderContext {
  channelLabel: string;
  tutorialId: string;
}

/** Les colonnes sont retrouvées par leur nom ; une colonne obligatoire absente arrête la lecture (docs/02). */
export function requireColumns(table: Table, columns: readonly string[], rc: ReaderContext): void {
  const present = new Set(table.header);
  const missing = columns.find((c) => !present.has(c));
  if (missing !== undefined) {
    throw new ImportError(
      'missing_column',
      messagesFr.errors.missing_column({ channel: rc.channelLabel, column: missing }),
      { tutorialId: rc.tutorialId, details: { column: missing, sheet: table.name } },
    );
  }
}

export function requireSheet(tables: readonly Table[], sheet: string, rc: ReaderContext): Table {
  const table = tables.find((t) => t.name === sheet);
  if (!table) {
    throw new ImportError(
      'missing_sheet',
      messagesFr.errors.missing_sheet({ channel: rc.channelLabel, sheet }),
      { tutorialId: rc.tutorialId, details: { sheet } },
    );
  }
  return table;
}

export function fileModified(rc: ReaderContext, details: Record<string, string>): ImportError {
  return new ImportError('file_modified', messagesFr.errors.file_modified(), {
    tutorialId: rc.tutorialId,
    details,
  });
}

/** Avertissements regroupés par colonne : une valeur illisible est ignorée, jamais un plantage. */
export class WarningCollector {
  private readonly unreadable = new Map<string, { row: number; count: number }>();
  private readonly others: ImportWarning[] = [];

  unreadableValue(column: string, row: number): void {
    const seen = this.unreadable.get(column);
    if (seen) seen.count += 1;
    else this.unreadable.set(column, { row, count: 1 });
  }

  add(warning: ImportWarning): void {
    this.others.push(warning);
  }

  list(): ImportWarning[] {
    const unreadable = [...this.unreadable].map(([column, { row, count }]) => ({
      code: 'unreadable_value',
      message: messagesFr.warnings.unreadable_value({ column, row, count }),
      details: { column, row: String(row), count: String(count) },
    }));
    return [...this.others, ...unreadable];
  }
}

/**
 * Moteur de calcul de Live Manager : fonctions pures, sans React, Next, Supabase ni API propre à Node.
 * Tourne à l'identique dans le navigateur et sur le serveur (CLAUDE.md, règle 2).
 */

// Modèle commun
export * from './model/schemas';

// Canaux
export type {
  AdapterImport,
  ChannelAdapter,
  ChannelCapabilities,
  FileKind,
  ParseContext,
} from './channels/types';
export { adapterFor, channelAdapters } from './channels/registry';

// Fichiers et erreurs
export { probeOf, readTabularFile } from './files/read';
export type { FileFormat, FileProbe, ParsedFile, Table } from './files/read';
export { sha256Hex } from './files/hash';
export { ImportError, isImportError } from './errors';
export { messagesFr } from './messages/fr';
export type { ErrorCode, WarningCode } from './messages/fr';

// Import, fusion, commandes
export { importFile } from './engine/import';
export { mergeImports } from './engine/merge';
export type { MergedData } from './engine/merge';
export { buildOrders } from './engine/orders';
export type { Order } from './engine/orders';

// Valeurs
export { parseMoney } from './values/money';
export type { ParsedMoney } from './values/money';
export {
  formatInTimeZone,
  localDateInTimeZone,
  parseSlashDate,
  parseUsDateTime,
  zonedTimeToInstant,
} from './values/dates';
export type { LocalDate } from './values/dates';

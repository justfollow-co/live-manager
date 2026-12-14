/**
 * Accès à la base : rôles, migrations, acteur déclaré par transaction, types générés.
 * Code serveur uniquement : jamais importé par un composant du navigateur (CLAUDE.md, règle 5).
 */
export { ROLES, ensureRoles, prepareDatabase, type RoleKey, type RolePasswords } from './roles';
// Migrations : `@live-manager/db/migrate` (scripts seulement ; jamais dans l'application).
export { withUser, withWorkspace } from './actor';
export { createPool, parseSafeInteger } from './pool';
export type { DB } from './types.gen';
export {
  createLogger,
  describeError,
  redact,
  type Logger,
  type LogSink,
  type SafeError,
} from './safe-log';
export { required } from './required';
export { LATEST_MIGRATION } from './latest';

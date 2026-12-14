/**
 * Accès à la base : rôles, migrations, acteur déclaré par transaction, types générés.
 * Code serveur uniquement : jamais importé par un composant du navigateur (CLAUDE.md, règle 5).
 */
export { ROLES, ensureRoles, prepareDatabase, type RoleKey, type RolePasswords } from './roles';
export {
  MIGRATIONS_DIR,
  appliedVersion,
  loadMigrations,
  migrate,
  type Migration,
  type MigrateResult,
} from './migrate';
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

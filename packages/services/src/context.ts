/**
 * Ce dont les services ont besoin, assemblé une fois au démarrage du processus (application ou worker) :
 * - `db` : Kysely sur le rôle lm_app (RLS, acteur déclaré par transaction) ;
 * - `authPool` : le rôle lm_auth, pour Better Auth et la marque « boutique à confirmer » ;
 * - `box` : le chiffrement des secrets ;
 * - `logger` : le journal nettoyé.
 * Aucune de ces valeurs ne sort du serveur.
 */
import { Kysely, PostgresDialect } from 'kysely';
import type { Pool } from 'pg';
import { createLogger, createPool, type DB, type Logger } from '@live-manager/db';
import { createAuth, type Auth } from './auth/auth';
import { createSecretBox, type SecretBox } from './crypto';
import type { ServerEnv } from './env';
import type { Mailer } from './mailer';
import { settleUnverifiedReset } from './workspace/review';

export type Deps = {
  env: Pick<ServerEnv, 'APP_URL' | 'BETTER_AUTH_SECRET' | 'NODE_ENV'>;
  db: Kysely<DB>;
  authPool: Pool;
  auth: Auth;
  box: SecretBox;
  logger: Logger;
};

/** Assemble les dépendances à partir de pools déjà ouverts (les tests passent les leurs). */
export function assembleDeps(parts: {
  env: Deps['env'];
  appPool: Pool;
  authPool: Pool;
  encryptionKeys: string;
  mailer: Mailer;
  logger?: Logger;
}): Deps {
  const logger = parts.logger ?? createLogger();
  const db = new Kysely<DB>({ dialect: new PostgresDialect({ pool: parts.appPool }) });
  const auth = createAuth({
    env: parts.env,
    pool: parts.authPool,
    mailer: parts.mailer,
    logger,
    onUnverifiedReset: (userId) => settleUnverifiedReset(db, userId),
  });
  return {
    env: parts.env,
    db,
    authPool: parts.authPool,
    auth,
    box: createSecretBox(parts.encryptionKeys),
    logger,
  };
}

/** Les dépendances du processus, depuis les variables d'environnement validées. */
export function createDeps(env: ServerEnv, mailer: Mailer, logger: Logger = createLogger()): Deps {
  const onPoolError = (error: unknown) => logger.error('db.pool', error);
  const appPool = createPool(env.DATABASE_APP_URL, { max: 10 });
  const authPool = createPool(env.DATABASE_AUTH_URL, { max: 5 });
  appPool.on('error', onPoolError);
  authPool.on('error', onPoolError);
  return assembleDeps({
    env,
    appPool,
    authPool,
    encryptionKeys: env.ENCRYPTION_KEYS,
    mailer,
    logger,
  });
}

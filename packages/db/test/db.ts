/**
 * Une base neuve par fichier de test, copiée de la base modèle migrée (global-setup.ts).
 * Les requêtes « en tant que » passent par SET LOCAL ROLE : mêmes droits et mêmes politiques qu'une vraie
 * connexion de lm_app ou lm_worker, sans mot de passe de test.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, inject } from 'vitest';
import { prepareDatabase } from '../src/roles';
import { TEMPLATE, withDatabase } from './global-setup';
import { required } from '../src/required';

export type Role = 'lm_app' | 'lm_worker' | 'lm_auth' | 'lm_owner';
export type Actor = { userId?: string; workspaceId?: string };

export type TestDb = {
  /** connexion administrateur à la base de test (graines, vérifications) */
  admin: pg.Pool;
  name: string;
  /** exécute `work` dans une transaction, en tant que `role`, avec l'acteur déclaré ; annulée à la fin */
  as: <T>(role: Role, actor: Actor, work: (c: pg.PoolClient) => Promise<T>) => Promise<T>;
  /** comme `as`, mais validée */
  asCommit: <T>(role: Role, actor: Actor, work: (c: pg.PoolClient) => Promise<T>) => Promise<T>;
};

/** describe() sauté quand aucun Postgres de test n'est configuré (en local seulement : obligatoire en CI). */
export const describeDb = inject('adminUrl') ? describe : describe.skip;

export function useTestDb(): () => TestDb {
  let db: TestDb | undefined;
  let rootPool: pg.Pool | undefined;
  beforeAll(async () => {
    const adminUrl = inject('adminUrl');
    if (!adminUrl) return;
    const name = `lm_test_${randomBytes(6).toString('hex')}`;
    rootPool = new pg.Pool({ connectionString: adminUrl, max: 1 });
    await rootPool.query(`create database ${name} template ${TEMPLATE} strategy file_copy`);
    const admin = new pg.Pool({ connectionString: withDatabase(adminUrl, name), max: 6 });
    const c = await admin.connect();
    await prepareDatabase(c, name);
    c.release();
    const run = async <T>(
      commit: boolean,
      role: Role,
      actor: Actor,
      work: (c: pg.PoolClient) => Promise<T>,
    ) => {
      const client = await admin.connect();
      try {
        await client.query('begin');
        await client.query(`set local role ${role}`);
        if (actor.userId)
          await client.query("select set_config('app.user_id', $1, true)", [actor.userId]);
        if (actor.workspaceId) {
          await client.query("select set_config('app.workspace_id', $1, true)", [
            actor.workspaceId,
          ]);
        }
        const result = await work(client);
        await client.query(commit ? 'commit' : 'rollback');
        return result;
      } catch (error) {
        await client.query('rollback');
        throw error;
      } finally {
        client.release();
      }
    };
    db = {
      admin,
      name,
      as: (role, actor, work) => run(false, role, actor, work),
      asCommit: (role, actor, work) => run(true, role, actor, work),
    };
  });
  afterAll(async () => {
    if (!db || !rootPool) return;
    await db.admin.end();
    // Sans « force » : on attend que les connexions se soient vraiment fermées, au lieu de les couper.
    for (let attempt = 0; ; attempt++) {
      try {
        await rootPool.query(`drop database if exists ${db.name}`);
        break;
      } catch (error) {
        if ((error as { code?: string }).code !== '55006' || attempt >= 50) throw error;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
    await rootPool.end();
  });
  return () => {
    if (!db) throw new Error('Base de test absente.');
    return db;
  };
}

/** Crée un compte (comme le ferait Better Auth, par lm_auth) et renvoie son identifiant. Adresse non confirmée par défaut. */
export async function createUser(
  db: TestDb,
  { verified = false, email = `${randomUUID()}@exemple.test` } = {},
): Promise<string> {
  return db.asCommit('lm_auth', {}, async (c) => {
    const { rows } = await c.query<{ id: string }>(
      `insert into auth."user" (name, email, "emailVerified") values ('', $1, $2) returning id`,
      [email, verified],
    );
    return required(rows[0]).id;
  });
}

/** Crée la boutique d'un compte par la fonction de la base, comme le fera la couche de service. */
export async function createWorkspace(
  db: TestDb,
  userId: string,
  name = 'Boutique',
): Promise<string> {
  return db.asCommit('lm_app', { userId }, async (c) => {
    const { rows } = await c.query<{ id: string }>(
      "select lm.create_workspace($1, $2, 'Europe/Paris', $3, 'k1') as id",
      [randomUUID(), name, randomBytes(44)],
    );
    return required(rows[0]).id;
  });
}

/** Code d'erreur Postgres d'une promesse rejetée, ou null si elle a réussi. */
export async function pgErrorCode(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise;
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? 'unknown';
  }
}

/**
 * Prépare une base modèle migrée une seule fois ; chaque fichier de test en tire une copie neuve (test/db.ts).
 * TEST_DATABASE_ADMIN_URL : compte administrateur d'un Postgres de test (docker compose, ou le service de
 * l'intégration continue). Absente en local : les tests de base sont sautés. Absente en CI : échec.
 */
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { loadMigrations, migrate } from '../src/migrate';
import { ensureRoles, prepareDatabase } from '../src/roles';

export const TEMPLATE = 'lm_test_template';

declare module 'vitest' {
  export interface ProvidedContext {
    adminUrl: string | null;
  }
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const adminUrl = process.env.TEST_DATABASE_ADMIN_URL ?? null;
  if (!adminUrl) {
    if (process.env.CI)
      throw new Error('TEST_DATABASE_ADMIN_URL est obligatoire dans l’intégration continue.');
    console.warn('TEST_DATABASE_ADMIN_URL absente : tests de base de données sautés.');
    project.provide('adminUrl', null);
    return async () => {};
  }
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await dropTestDatabases(admin);
  await admin.query(`create database ${TEMPLATE}`);
  await ensureRoles(admin, {}, { alterExisting: false });
  await admin.end();

  const template = new pg.Client({ connectionString: withDatabase(adminUrl, TEMPLATE) });
  await template.connect();
  await prepareDatabase(template, TEMPLATE);
  await migrate(template, await loadMigrations());
  await template.end();

  project.provide('adminUrl', adminUrl);
  return async () => {
    const c = new pg.Client({ connectionString: adminUrl });
    await c.connect();
    await dropTestDatabases(c);
    await c.end();
  };
}

export function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

async function dropTestDatabases(admin: pg.Client): Promise<void> {
  const { rows } = await admin.query<{ datname: string }>(
    "select datname from pg_database where datname like 'lm\\_test\\_%'",
  );
  for (const { datname } of rows) {
    await admin.query(`drop database if exists ${datname} with (force)`);
  }
}

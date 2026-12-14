/**
 * `pnpm db:types` : régénère src/types.gen.ts depuis une base neuve, migrée de zéro (jamais depuis une base de
 * travail qui aurait dérivé). `--verify` échoue si le fichier commité n'est plus à jour.
 * TEST_DATABASE_ADMIN_URL : Postgres de développement ou de test (compte administrateur).
 */
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';
import { loadMigrations, migrate } from '../migrate';
import { ensureRoles, prepareDatabase } from '../roles';
import { createLogger } from '../safe-log';

export const TYPES_FILE = fileURLToPath(new URL('../types.gen.ts', import.meta.url));
const CODEGEN = fileURLToPath(new URL('../../node_modules/.bin/kysely-codegen', import.meta.url));

function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

/** Migre une base jetable et lance kysely-codegen dessus. */
export async function generateTypes(
  adminUrl: string,
  outFile: string,
  verify = false,
): Promise<void> {
  const name = `lm_types_${randomBytes(6).toString('hex')}`;
  const root = new pg.Client({ connectionString: adminUrl });
  await root.connect();
  try {
    await root.query(`create database ${name}`);
    await ensureRoles(root, {}, { alterExisting: false });
    const client = new pg.Client({ connectionString: withDatabase(adminUrl, name) });
    await client.connect();
    try {
      await prepareDatabase(client, name);
      await migrate(client, await loadMigrations());
    } finally {
      await client.end();
    }
    await promisify(execFile)(CODEGEN, [
      '--dialect',
      'postgres',
      '--url',
      withDatabase(adminUrl, name),
      '--include-pattern',
      'public.*',
      '--date-parser',
      'string',
      '--type-mapping',
      JSON.stringify({ int8: 'number' }),
      '--out-file',
      outFile,
      '--log-level',
      'error',
      ...(verify ? ['--verify'] : []),
    ]);
  } finally {
    await root.query(`drop database if exists ${name} with (force)`);
    await root.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
  if (!adminUrl) {
    console.error('Il manque TEST_DATABASE_ADMIN_URL (voir .env.example).');
    process.exit(1);
  }
  generateTypes(adminUrl, TYPES_FILE, process.argv.includes('--verify')).then(
    () => console.log(`Types écrits : ${TYPES_FILE}`),
    (error: unknown) => {
      createLogger().error('db.types', error);
      process.exit(1);
    },
  );
}

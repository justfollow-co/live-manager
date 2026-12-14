/**
 * Migrations SQL versionnées (CLAUDE.md : jamais de modification manuelle de la base). Chaque fichier
 * `NNNN_nom.sql` de migrations/ est appliqué une fois, dans sa propre transaction, en tant que lm_owner.
 * Une migration déjà appliquée ne se modifie pas : son empreinte est vérifiée à chaque passage.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ClientBase } from 'pg';
import { ROLES } from './roles';

export const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url));

/** Verrou consultatif : deux migrateurs lancés en même temps s'attendent au lieu de se marcher dessus. */
const MIGRATION_LOCK = 4_242_001;

export type Migration = { version: number; name: string; sql: string; checksum: string };

export async function loadMigrations(dir: string = MIGRATIONS_DIR): Promise<Migration[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const migrations: Migration[] = [];
  for (const file of files) {
    const match = /^(\d{4})_([a-z0-9_]+)\.sql$/.exec(file);
    if (!match) throw new Error(`Nom de migration invalide : ${file} (attendu : NNNN_nom.sql)`);
    const sql = await readFile(join(dir, file), 'utf8');
    const version = Number(match[1]);
    if (migrations.some((m) => m.version === version))
      throw new Error(`Version de migration en double : ${version}`);
    migrations.push({
      version,
      name: String(match[2]),
      sql,
      checksum: createHash('sha256').update(sql).digest('hex'),
    });
  }
  return migrations;
}

export type MigrateResult = { applied: number[]; alreadyApplied: number[] };

/** Applique les migrations manquantes. `client` doit être connecté en lm_owner (ou l'administrateur, voir SET ROLE). */
export async function migrate(client: ClientBase, migrations: Migration[]): Promise<MigrateResult> {
  await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK]);
  try {
    await client.query(`set role ${ROLES.owner}`);
    await client.query('create schema if not exists lm');
    await client.query(`create table if not exists lm.schema_migrations (
      version integer primary key,
      name text not null,
      checksum text not null,
      applied_at timestamptz not null default now()
    )`);
    const done = new Map(
      (
        await client.query<{ version: number; checksum: string }>(
          'select version, checksum from lm.schema_migrations',
        )
      ).rows.map((r) => [r.version, r.checksum]),
    );
    for (const [version] of done) {
      if (!migrations.some((m) => m.version === version)) {
        throw new Error(`La base contient la migration ${version}, absente du dépôt.`);
      }
    }
    const result: MigrateResult = { applied: [], alreadyApplied: [] };
    for (const m of migrations) {
      const checksum = done.get(m.version);
      if (checksum !== undefined) {
        if (checksum !== m.checksum) {
          throw new Error(
            `La migration ${m.version}_${m.name} a été modifiée après avoir été appliquée.`,
          );
        }
        result.alreadyApplied.push(m.version);
        continue;
      }
      await client.query('begin');
      try {
        await client.query(m.sql);
        await client.query(
          'insert into lm.schema_migrations (version, name, checksum) values ($1, $2, $3)',
          [m.version, m.name, m.checksum],
        );
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw new Error(`Migration ${m.version}_${m.name} : ${(error as Error).message}`, {
          cause: error,
        });
      }
      result.applied.push(m.version);
    }
    return result;
  } finally {
    await client.query('reset role');
    await client.query('select pg_advisory_unlock($1)', [MIGRATION_LOCK]);
  }
}

/** Version la plus haute appliquée, ou null (route de santé : « migrations à jour »). */
export async function appliedVersion(client: ClientBase): Promise<number | null> {
  const { rows } = await client.query<{ v: number | null }>(
    `select case when to_regclass('lm.schema_migrations') is null then null
                 else (select max(version) from lm.schema_migrations) end as v`,
  );
  return rows[0]?.v ?? null;
}

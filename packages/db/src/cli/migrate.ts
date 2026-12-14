/**
 * `pnpm db:migrate` : amorce les rôles et applique les migrations.
 *
 * - DATABASE_ADMIN_URL (compte administrateur de Postgres) : crée ou met à jour les rôles, avec les mots de passe
 *   lus dans DATABASE_APP_URL, DATABASE_WORKER_URL et DATABASE_AUTH_URL, donne la base à lm_owner, puis applique
 *   les migrations en tant que lm_owner (SET ROLE).
 * - Sinon DATABASE_OWNER_URL (connexion en lm_owner) : applique seulement les migrations.
 * - `--roles-only` (avec DATABASE_ADMIN_URL) : crée les rôles et prépare la base, sans migration. Sert à restaurer
 *   une sauvegarde dans un Postgres neuf (docs/08, « Restaurer ») : les tables viennent de la sauvegarde.
 * Aucun mot de passe n'est jamais affiché.
 */
import pg from 'pg';
import { loadMigrations, migrate } from '../migrate';
import { ensureRoles, prepareDatabase, type RolePasswords } from '../roles';
import { required } from '../required';
import { createLogger } from '../safe-log';

function passwordOf(variable: string): string | undefined {
  const value = process.env[variable];
  if (!value) return undefined;
  const password = decodeURIComponent(new URL(value).password);
  return password || undefined;
}

async function main(): Promise<void> {
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  const ownerUrl = process.env.DATABASE_OWNER_URL;
  const rolesOnly = process.argv.includes('--roles-only');
  if (rolesOnly && !adminUrl) throw new Error('--roles-only demande DATABASE_ADMIN_URL.');
  if (!adminUrl && !ownerUrl) {
    throw new Error('Il manque DATABASE_ADMIN_URL (premier démarrage) ou DATABASE_OWNER_URL.');
  }
  const client = new pg.Client({ connectionString: adminUrl ?? ownerUrl });
  await client.connect();
  try {
    if (adminUrl) {
      const passwords: RolePasswords = {
        app: passwordOf('DATABASE_APP_URL'),
        worker: passwordOf('DATABASE_WORKER_URL'),
        auth: passwordOf('DATABASE_AUTH_URL'),
        owner: passwordOf('DATABASE_OWNER_URL'),
      };
      await ensureRoles(client, passwords);
      const { rows } = await client.query<{ db: string }>('select current_database() as db');
      const database = required(rows[0], 'nom de base').db;
      await prepareDatabase(client, database);
      if (rolesOnly) {
        console.log('Rôles prêts ; aucune migration appliquée (--roles-only).');
        return;
      }
    }
    const result = await migrate(client, await loadMigrations());
    console.log(
      result.applied.length
        ? `Migrations appliquées : ${result.applied.join(', ')}.`
        : `Base à jour (${result.alreadyApplied.length} migrations).`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  createLogger().error('db.migrate', error);
  process.exit(1);
});

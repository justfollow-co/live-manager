/**
 * `pnpm db:migrate` : amorce les rôles et applique les migrations.
 *
 * - DATABASE_ADMIN_URL (compte administrateur de Postgres) : crée ou met à jour les rôles, avec les mots de passe
 *   lus dans DATABASE_APP_URL, DATABASE_WORKER_URL et DATABASE_AUTH_URL, donne la base à lm_owner, puis applique
 *   les migrations en tant que lm_owner (SET ROLE).
 * - Sinon DATABASE_OWNER_URL (connexion en lm_owner) : applique seulement les migrations.
 * Aucun mot de passe n'est jamais affiché.
 */
import pg from 'pg';
import { loadMigrations, migrate } from '../migrate';
import { ensureRoles, prepareDatabase, type RolePasswords } from '../roles';
import { required } from '../required';

function passwordOf(variable: string): string | undefined {
  const value = process.env[variable];
  if (!value) return undefined;
  const password = decodeURIComponent(new URL(value).password);
  return password || undefined;
}

async function main(): Promise<void> {
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  const ownerUrl = process.env.DATABASE_OWNER_URL;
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
  // Le message d'erreur de pg ne contient pas le mot de passe ; on n'affiche jamais l'URL.
  console.error((error as Error).message);
  process.exit(1);
});

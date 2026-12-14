/**
 * Toute requête de la couche de service s'exécute dans une transaction qui déclare d'abord son acteur
 * (docs/04 §6, « Rôles et isolation »). La valeur ne vit que le temps de la transaction : une connexion rendue
 * au pool ne garde aucun acteur. Sans acteur déclaré, les politiques RLS ne laissent rien passer.
 */
import { sql, type Kysely, type Transaction } from 'kysely';

/** Pour l'application (rôle lm_app) : l'utilisateur connecté. */
export async function withUser<DB, T>(
  db: Kysely<DB>,
  userId: string,
  work: (tx: Transaction<DB>) => Promise<T>,
): Promise<T> {
  assertUuid(userId);
  return db.transaction().execute(async (tx) => {
    await sql`select set_config('app.user_id', ${userId}, true)`.execute(tx);
    return work(tx);
  });
}

/** Pour le worker (rôle lm_worker) : la boutique pour laquelle il agit, une à la fois. */
export async function withWorkspace<DB, T>(
  db: Kysely<DB>,
  workspaceId: string,
  work: (tx: Transaction<DB>) => Promise<T>,
): Promise<T> {
  assertUuid(workspaceId);
  return db.transaction().execute(async (tx) => {
    await sql`select set_config('app.workspace_id', ${workspaceId}, true)`.execute(tx);
    return work(tx);
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(value: string): void {
  if (!UUID.test(value)) throw new Error('Acteur invalide : identifiant attendu.');
}

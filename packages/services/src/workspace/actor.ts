/**
 * Point d'entrée de tout service qui touche une boutique : transaction avec l'utilisateur déclaré (RLS), puis
 * la règle de l'écran de choix (décision A du 14/12/2026) : tant qu'une boutique reprise par « mot de passe
 * oublié » n'a pas été confirmée ou effacée, aucun autre service ne répond.
 */
import { sql, type Transaction } from 'kysely';
import { withUser, type DB } from '@live-manager/db';
import type { SessionUser } from '../auth/account';
import type { Deps } from '../context';
import { ServiceError } from '../errors';
import { DATA_TABLES } from './tables';

export type Tx = Transaction<DB>;

export type WorkspaceRow = {
  id: string;
  name: string;
  timezone: string;
  onboardingStep: 'channels' | 'vat' | 'done';
  createdAt: Date;
};

/** La boutique de l'utilisateur déclaré, ou null (v1 : une seule par compte). */
export async function findWorkspace(tx: Tx): Promise<WorkspaceRow | null> {
  const row = await tx
    .selectFrom('workspaces')
    .select(['id', 'name', 'timezone', 'onboarding_step', 'created_at'])
    .orderBy('created_at')
    .limit(1)
    .executeTakeFirst();
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    timezone: row.timezone,
    onboardingStep: row.onboarding_step as WorkspaceRow['onboardingStep'],
    createdAt: row.created_at,
  };
}

/** La boutique visible contient-elle des données (tables de DATA_TABLES) ? */
export async function workspaceHasData(tx: Tx): Promise<boolean> {
  const checks = DATA_TABLES.map((t) => sql`exists (select 1 from ${sql.table(t)})`);
  const { rows } = await sql<{
    any: boolean;
  }>`select ${sql.join(checks, sql` or `)} as any`.execute(tx);
  return rows[0]?.any === true;
}

export async function clearWorkspaceReview(deps: Deps, userId: string): Promise<void> {
  await deps.authPool.query('update "user" set "workspaceReviewRequired" = false where id = $1', [
    userId,
  ]);
}

/**
 * La marque « boutique à confirmer » s'applique-t-elle encore ? Elle tombe d'elle-même si la boutique n'existe
 * pas ou ne contient aucune donnée : il n'y a alors rien à protéger ni à effacer.
 */
export async function reviewPending(
  deps: Deps,
  actor: SessionUser,
  tx: Tx,
  workspace: WorkspaceRow | null,
): Promise<boolean> {
  if (!actor.workspaceReviewRequired) return false;
  if (workspace && (await workspaceHasData(tx))) return true;
  await clearWorkspaceReview(deps, actor.userId);
  return false;
}

/** Transaction de l'utilisateur, écran de choix respecté ; la boutique peut ne pas exister encore. */
export async function asUser<T>(
  deps: Deps,
  actor: SessionUser,
  work: (tx: Tx, workspace: WorkspaceRow | null) => Promise<T>,
): Promise<T> {
  return withUser(deps.db, actor.userId, async (tx) => {
    const workspace = await findWorkspace(tx);
    if (await reviewPending(deps, actor, tx, workspace)) {
      throw new ServiceError('workspace_review_required');
    }
    return work(tx, workspace);
  });
}

/** Comme asUser, mais la boutique doit exister. */
export async function inWorkspace<T>(
  deps: Deps,
  actor: SessionUser,
  work: (tx: Tx, workspace: WorkspaceRow) => Promise<T>,
): Promise<T> {
  return asUser(deps, actor, async (tx, workspace) => {
    if (!workspace) throw new ServiceError('workspace_missing');
    return work(tx, workspace);
  });
}

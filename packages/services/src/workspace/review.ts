/**
 * État du compte à l'arrivée, et écran « Une boutique existe déjà sur ce compte » (décision A du 14/12/2026).
 *
 * Cas c : « mot de passe oublié » a réussi sur une adresse jamais confirmée (marque posée par auth.ts) et la
 * boutique contient des données → écran de choix, et rien d'autre tant qu'il n'est pas tranché :
 * - « C'est la mienne, je la garde » : la marque tombe ;
 * - « Je repars de zéro » : la boutique et tout ce qu'elle contient sont effacés (lm.restart_workspace), puis
 *   la marque tombe ; la nouvelle boutique, vide, naît à la première question du démarrage.
 * Cas c sans données : la boutique n'a que ses réglages de démarrage → effacée sans rien demander dès la
 * réinitialisation (settleUnverifiedReset) ; personne n'hérite d'un réglage choisi par un inconnu.
 * Cas d : adresse déjà confirmée avant l'oubli → aucune marque, aucun écran.
 */
import { sql, type Kysely } from 'kysely';
import { withUser, type DB } from '@live-manager/db';
import type { SessionUser } from '../auth/account';
import type { Deps } from '../context';
import { ServiceError } from '../errors';
import { clearWorkspaceReview, findWorkspace, reviewPending, workspaceHasData } from './actor';

export type AccountState =
  | { kind: 'review'; workspaceCreatedAt: string; timezone: string }
  | { kind: 'onboarding'; step: 'name' | 'channels' | 'vat' }
  | { kind: 'ready' };

/** Où envoyer l'utilisateur : écran de choix, question du démarrage, ou application. */
export async function getAccountState(deps: Deps, actor: SessionUser): Promise<AccountState> {
  return withUser(deps.db, actor.userId, async (tx) => {
    const workspace = await findWorkspace(tx);
    if (workspace && (await reviewPending(deps, actor, tx, workspace))) {
      return {
        kind: 'review',
        workspaceCreatedAt: workspace.createdAt.toISOString(),
        timezone: workspace.timezone,
      };
    }
    if (!workspace) {
      // La marque n'a plus d'objet sans boutique.
      if (actor.workspaceReviewRequired) await clearWorkspaceReview(deps, actor.userId);
      return { kind: 'onboarding', step: 'name' };
    }
    if (workspace.onboardingStep === 'done') return { kind: 'ready' };
    return { kind: 'onboarding', step: workspace.onboardingStep };
  });
}

export type ReviewDecision = 'keep' | 'restart';

/** Tranche l'écran de choix. Refusé s'il n'y a rien à trancher. */
export async function decideWorkspaceReview(
  deps: Deps,
  actor: SessionUser,
  decision: ReviewDecision,
): Promise<AccountState> {
  await withUser(deps.db, actor.userId, async (tx) => {
    const workspace = await findWorkspace(tx);
    if (!workspace || !(await reviewPending(deps, actor, tx, workspace))) {
      throw new ServiceError('not_found');
    }
    if (decision === 'restart') {
      await sql`select lm.restart_workspace(${workspace.id}::uuid)`.execute(tx);
    }
  });
  // Après l'effacement validé : si cette étape échouait, l'écran reviendrait, et la boutique vide le ferait
  // tomber de lui-même.
  await clearWorkspaceReview(deps, actor.userId);
  return getAccountState(deps, { ...actor, workspaceReviewRequired: false });
}

/**
 * Appelé par la couche des comptes quand « mot de passe oublié » réussit sur une adresse jamais confirmée.
 * Boutique avec données → vrai : l'écran de choix sera demandé. Boutique de démarrage seule → effacée tout de
 * suite, faux. Pas de boutique → faux.
 */
export async function settleUnverifiedReset(db: Kysely<DB>, userId: string): Promise<boolean> {
  return withUser(db, userId, async (tx) => {
    const workspace = await findWorkspace(tx);
    if (!workspace) return false;
    if (await workspaceHasData(tx)) return true;
    await sql`select lm.restart_workspace(${workspace.id}::uuid)`.execute(tx);
    return false;
  });
}

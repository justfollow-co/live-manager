/**
 * Session et aiguillage des écrans (côté serveur) : qui est connecté, et où l'envoyer — écran de choix,
 * question du démarrage ou application. Les écrans lisent par ici ; ils écrivent par /api/v1.
 */
import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  availableChannels,
  channelTutorial,
  getAccountState,
  getSessionUser,
  getWorkspace,
  listChannels,
  type AccountState,
  type ChannelView,
  type SessionUser,
  type WorkspaceView,
} from '@live-manager/services';
import { deps } from './services';

export const ROUTES = {
  signIn: '/connexion',
  review: '/boutique-existante',
  onboarding: '/demarrage',
  home: '/',
  import: '/importer',
} as const;

export async function currentUser(): Promise<SessionUser | null> {
  // Les en-têtes d'abord : la page devient dynamique (jamais pré-rendue à la compilation, sans configuration).
  const requestHeaders = await headers();
  return getSessionUser(deps().auth, requestHeaders);
}

/** Utilisateur connecté, ou retour à la connexion. */
export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect(ROUTES.signIn);
  return user;
}

/** Utilisateur dont la boutique est prête (choix tranché, démarrage fini) ; sinon, l'écran qui l'attend. */
export async function requireReadyUser(): Promise<SessionUser> {
  const user = await requireUser();
  const state = await getAccountState(deps(), user);
  if (state.kind === 'review') redirect(ROUTES.review);
  if (state.kind === 'onboarding') redirect(ROUTES.onboarding);
  return user;
}

/** Pages de connexion et d'inscription : une session ouverte va directement à l'application. */
export async function redirectIfSignedIn(): Promise<void> {
  if (await currentUser()) redirect(ROUTES.home);
}

export const accountState = (user: SessionUser): Promise<AccountState> =>
  getAccountState(deps(), user);

/** Lectures des écrans (les écritures passent par /api/v1, avec le contrôle d'origine). */
export const readWorkspace = (user: SessionUser): Promise<WorkspaceView> =>
  getWorkspace(deps(), user);
export const readChannels = (user: SessionUser): Promise<ChannelView[]> =>
  listChannels(deps(), user);
export { availableChannels, channelTutorial };

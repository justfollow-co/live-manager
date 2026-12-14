/**
 * Ce que l'application fait des comptes : servir les routes autorisées de Better Auth, lire la session,
 * exiger une adresse confirmée avant une action sensible.
 */
import type { Auth } from './auth';
import { AUTH_PATHS } from './auth';

export const AUTH_BASE_PATH = '/api/auth';

/** Route /api/auth/* : seuls les chemins de AUTH_PATHS passent, le reste répond 404. */
export function createAuthHandler(auth: Auth) {
  const allowed = new Set<string>(AUTH_PATHS);
  return async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (!path.startsWith(`${AUTH_BASE_PATH}/`) || !allowed.has(path.slice(AUTH_BASE_PATH.length))) {
      return new Response('Not Found', { status: 404 });
    }
    return auth.handler(request);
  };
}

export type SessionUser = {
  userId: string;
  /** l'adresse de la session, pour ses seuls écrans (renvoi du code) ; jamais journalisée */
  email: string;
  emailVerified: boolean;
  /** la boutique doit être confirmée ou effacée avant tout autre écran (0007) */
  workspaceReviewRequired: boolean;
};

/** L'utilisateur de la session portée par ces en-têtes (cookie), ou null. */
export async function getSessionUser(auth: Auth, headers: Headers): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers, query: { disableCookieCache: true } });
  if (!session) return null;
  return {
    userId: session.user.id,
    email: session.user.email,
    emailVerified: session.user.emailVerified,
    workspaceReviewRequired: session.user.workspaceReviewRequired === true,
  };
}

export class EmailNotVerifiedError extends Error {
  readonly code = 'email_not_verified';
  constructor() {
    super('Adresse e-mail non confirmée.');
    this.name = 'EmailNotVerifiedError';
  }
}

/**
 * À appeler avant toute action sensible : connecter une clé de plateforme, créer une clé d'API, partager un
 * rapport, payer (décision du 14/12/2026). Vérifié côté serveur, jamais seulement dans l'interface.
 */
export function requireVerifiedEmail(user: Pick<SessionUser, 'emailVerified'>): void {
  if (!user.emailVerified) throw new EmailNotVerifiedError();
}

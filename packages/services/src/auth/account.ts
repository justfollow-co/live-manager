/**
 * Ce que l'application fait des comptes : servir les routes autorisées de Better Auth, lire la session,
 * exiger une adresse confirmée avant une action sensible.
 */
import type { Auth } from './auth';
import { AUTH_PATHS } from './auth';

export const AUTH_BASE_PATH = '/api/auth';

/**
 * Code de confirmation de l'adresse : la demande, le renvoi et la saisie exigent la session du compte concerné
 * (décision du 14/12/2026). Contrôlé ici, avant Better Auth : sans session, la route répond 401 sans envoyer
 * d'e-mail ni toucher à aucun compteur (limites par IP et par adresse, essais du code).
 */
export const SESSION_ONLY_PATHS: ReadonlySet<string> = new Set([
  '/email-otp/send-verification-otp',
  '/email-otp/verify-email',
]);

const refusal = (status: number, code: string, message: string) =>
  new Response(JSON.stringify({ code, message }), {
    status,
    headers: { 'content-type': 'application/json' },
  });

async function sessionOnlyRefusal(auth: Auth, path: string, request: Request) {
  const session = await auth.api.getSession({
    headers: request.headers,
    query: { disableCookieCache: true },
  });
  if (!session) return refusal(401, 'UNAUTHORIZED', 'Session required');
  let body: unknown;
  try {
    body = await request.clone().json();
  } catch {
    return refusal(400, 'INVALID_BODY', 'Invalid body');
  }
  const fields = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const email = typeof fields.email === 'string' ? fields.email.trim().toLowerCase() : null;
  if (email !== session.user.email.toLowerCase()) {
    return refusal(403, 'FORBIDDEN', 'Not this account');
  }
  // Ce chemin ne sert qu'à la confirmation de l'adresse (le mot de passe oublié a sa propre route).
  if (path === '/email-otp/send-verification-otp' && fields.type !== 'email-verification') {
    return refusal(400, 'INVALID_TYPE', 'Invalid type');
  }
  return null;
}

/** Route /api/auth/* : seuls les chemins de AUTH_PATHS passent, le reste répond 404. */
export function createAuthHandler(auth: Auth) {
  const allowed = new Set<string>(AUTH_PATHS);
  return async (request: Request): Promise<Response> => {
    const fullPath = new URL(request.url).pathname;
    const path = fullPath.slice(AUTH_BASE_PATH.length);
    if (!fullPath.startsWith(`${AUTH_BASE_PATH}/`) || !allowed.has(path)) {
      return new Response('Not Found', { status: 404 });
    }
    if (SESSION_ONLY_PATHS.has(path)) {
      const refused = await sessionOnlyRefusal(auth, path, request);
      if (refused) return refused;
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

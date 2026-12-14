/**
 * Couche de service : les cas d'usage appelés par l'interface, l'API /api/v1 et le worker (docs/04 §7).
 * Les écrans et les routes passent par ici, jamais par la base directement (CLAUDE.md, règle 10).
 * Code serveur uniquement : l'application ne l'importe que depuis ses fichiers serveur.
 */
import { channelAdapters } from '@live-manager/core';

export const SERVICES_PACKAGE = '@live-manager/services';

/** Canaux proposés au démarrage (identifiant et libellé), lus dans le registre des adaptateurs. */
export function availableChannels(): { id: string; label: string }[] {
  return channelAdapters.map((a) => ({ id: a.id, label: a.label }));
}

export { EnvError, loadServerEnv, type ServerEnv } from './env';
export { createSmtpMailer, type Email, type Mailer } from './mailer';
export { AUTH_PATHS, OTP, createAuth, type Auth, type AuthDeps } from './auth/auth';
export {
  AUTH_BASE_PATH,
  EmailNotVerifiedError,
  createAuthHandler,
  getSessionUser,
  requireVerifiedEmail,
  type SessionUser,
} from './auth/account';

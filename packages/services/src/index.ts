/**
 * Couche de service : les cas d'usage appelés par l'interface, l'API /api/v1 et le worker (docs/04 §7).
 * Les écrans et les routes passent par ici, jamais par la base directement (CLAUDE.md, règle 10).
 * Code serveur uniquement : l'application ne l'importe que depuis ses fichiers serveur.
 */
import { channelAdapters, type ChannelHue } from '@live-manager/core';

export const SERVICES_PACKAGE = '@live-manager/services';

/** Canaux proposés au démarrage, lus dans le registre des adaptateurs. */
export function availableChannels(): {
  id: string;
  label: string;
  hue: ChannelHue;
  connectable: boolean;
}[] {
  return channelAdapters.map((a) => ({
    id: a.id,
    label: a.label,
    hue: a.hue,
    connectable: a.api !== undefined,
  }));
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
export {
  createSecretBox,
  parseEncryptionKeys,
  CryptoConfigError,
  DecryptError,
  type SecretBox,
  type Sealed,
} from './crypto';
export { ServiceError, isServiceError, ERROR_STATUS, type ErrorCode } from './errors';
export { assembleDeps, createDeps, type Deps } from './context';
export {
  getAccountState,
  decideWorkspaceReview,
  type AccountState,
  type ReviewDecision,
} from './workspace/review';
export {
  answerChannels,
  answerVat,
  channelTutorial,
  createWorkspace,
  getWorkspace,
  listChannels,
  putChannel,
  updateWorkspace,
  type ChannelView,
  type WorkspaceView,
} from './workspace/workspace';
export { storeChannelKey } from './workspace/connection';
export { API_V1_BASE, handleApiV1, sameOrigin } from './api/v1';
export { fr as serverMessages } from './messages/fr';
export { createLogger, type Logger } from '@live-manager/db';
export type { ChannelHue, ConnectTutorial, TutorialStep } from '@live-manager/core';
export { checkHealth, WORKER_STALE_MS, type HealthReport } from './worker/health';
export * from './worker';

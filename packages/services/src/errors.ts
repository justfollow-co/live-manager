/**
 * Erreurs des services : un code stable (pour l'API et les écrans) et un message en français, court, sans
 * donnée personnelle ni secret. L'API les renvoie telles quelles (`{ error: { code, message } }`).
 */
import { fr } from './messages/fr';

export const ERROR_STATUS = {
  unauthenticated: 401,
  email_not_verified: 403,
  forbidden_origin: 403,
  workspace_review_required: 409,
  workspace_missing: 409,
  workspace_exists: 409,
  onboarding_order: 409,
  not_found: 404,
  invalid_input: 400,
  unknown_channel: 400,
  channel_not_connectable: 400,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export class ServiceError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string = fr.errors[code],
  ) {
    super(message);
    this.name = 'ServiceError';
    this.status = ERROR_STATUS[code];
  }
}

export const isServiceError = (error: unknown): error is ServiceError =>
  error instanceof ServiceError;

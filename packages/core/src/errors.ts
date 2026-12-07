import type { ErrorCode } from './messages/fr';

/**
 * Erreur d'import destinée à l'utilisateur : un code stable, un message en français et le tutoriel à afficher
 * (docs/06 §6 : « un message, un geste »). Un fichier en erreur n'est jamais importé à moitié.
 */
export class ImportError extends Error {
  readonly code: ErrorCode;
  /** Identifiant du tutoriel à ouvrir (`<canal>.<type de fichier>`), ou `null` si aucun n'est pertinent. */
  readonly tutorialId: string | null;
  readonly details: Readonly<Record<string, string>>;

  constructor(
    code: ErrorCode,
    message: string,
    options: { tutorialId?: string | null; details?: Record<string, string> } = {},
  ) {
    super(message);
    this.name = 'ImportError';
    this.code = code;
    this.tutorialId = options.tutorialId ?? null;
    this.details = options.details ?? {};
  }
}

export function isImportError(e: unknown): e is ImportError {
  return e instanceof ImportError;
}

import type { FileProbe, ParsedFile } from '../files/read';
import type { ChannelId, ChannelImport, ImportWarning } from '../model/schemas';

/**
 * Ce qu'un canal sait dire (docs/03 §12.1, docs/04 §3). Le moteur et les écrans lisent ces capacités ;
 * ils ne testent jamais le nom d'un canal (CLAUDE.md, règle 9).
 */
export interface ChannelCapabilities {
  /** Lives reconstruits à partir des commandes, ou fournis par la plateforme. */
  sessions: 'detected' | 'provided';
  /** D'où viennent les frais ; `none` → taux saisi par le vendeur (docs/03 §12.8). */
  fees: 'separate_file' | 'same_file' | 'api_report' | 'none';
  hasCancellations: boolean;
  /** Sait-on ce qui reste à recevoir ? */
  hasPending: boolean;
  ads: 'manual' | 'from_file';
  platformCollectsVat: boolean | 'unknown';
}

/** Un type de fichier accepté par un canal. Son identifiant est aussi celui de son tutoriel (docs/06). */
export interface FileKind {
  id: string;
  /** Rôle du fichier dans le modèle commun. */
  role: 'orders' | 'settlements';
}

/** Contexte de lecture : réglages de la boutique utiles à l'interprétation des fichiers. */
export interface ParseContext {
  /** Fuseau IANA de la boutique : les heures sans fuseau des fichiers y sont interprétées. */
  timeZone: string;
  /**
   * Remplace le pseudo d'une acheteuse par une empreinte (docs/04 §5). Fournie par l'appelant ;
   * le moteur ne garde jamais le pseudo en clair.
   */
  buyerKey: (channel: ChannelId, handle: string) => string;
}

/** Ce que l'adaptateur rend : le modèle commun, sauf l'empreinte du fichier, ajoutée par le moteur. */
export type AdapterImport = Omit<ChannelImport, 'meta'> & {
  meta: Omit<ChannelImport['meta'], 'sha256' | 'channel' | 'fileKind' | 'fileName'>;
};

export interface ChannelAdapter {
  id: ChannelId;
  /** Libellé affiché du canal. */
  label: string;
  capabilities: ChannelCapabilities;
  fileKinds: readonly FileKind[];
  /** Reconnaît un fichier d'après son nom, son format et ses en-têtes ; `null` s'il n'est pas de ce canal. */
  detect(probe: FileProbe): FileKind | null;
  /** Lit un fichier reconnu. Lève une `ImportError` (colonne obligatoire absente…) ; jamais d'import à moitié. */
  parse(file: ParsedFile, kind: FileKind, ctx: ParseContext): AdapterImport;
}

export type { ImportWarning };

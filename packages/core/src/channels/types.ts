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
  /** Fichier déposé, ou réponses de l'API d'un canal connecté (jamais proposé par `detect`). */
  source: 'file' | 'api';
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

/** Requête planifiée par un adaptateur ; exécutée par `packages/services`, jamais par le moteur (docs/04 §3). */
export type ApiRequest =
  | {
      kind: 'api';
      /** Clé unique de la requête dans une synchronisation : sert à savoir si elle a déjà reçu sa réponse. */
      id: string;
      method: 'GET' | 'POST';
      /** Chemin relatif à l'adresse de base du canal, déjà encodé ; toujours une route de `allowedRoutes`. */
      path: string;
      query: Readonly<Record<string, string>>;
      body?: unknown;
      /** Attendre au moins ce délai avant de l'envoyer (interrogation d'un rapport en cours). */
      delayMs?: number;
    }
  | {
      /** Fichier à télécharger à une adresse fournie par une réponse (rapport), sans la clé du canal. */
      kind: 'file';
      id: string;
      url: string;
    };

/** Réponse rendue à l'adaptateur : corps JSON lu (`api`) ou texte du fichier (`file`). */
export interface ApiResponse {
  request: ApiRequest;
  status: number;
  body: unknown;
  receivedAt: Date;
}

/** Route autorisée d'un canal : méthode et gabarit (`/orders/{order_id}/items`). */
export interface ApiRoute {
  method: 'GET' | 'POST';
  template: string;
}

/** État de synchronisation d'une connexion, propre à chaque canal : JSON pur, conservé par les services. */
export type SyncCursor = Readonly<Record<string, unknown>>;

/**
 * Entrée par API d'un canal (docs/04 §3 bis). Tout est pur : les services exécutent les requêtes et rendent
 * les réponses. Boucle d'une synchronisation :
 * `tant que plan(curseur, réponses, maintenant)` rend des requêtes, les exécuter et ajouter leurs réponses ;
 * puis `map(réponses)` → modèle commun, et `nextCursor(réponses)` → curseur à conserver.
 */
export interface ChannelApi {
  requiredScopes: readonly string[];
  allowedRoutes: readonly ApiRoute[];
  /**
   * Requêtes encore à faire, d'après celles déjà répondues ; `[]` quand la synchronisation est finie.
   * `now` est fixé une fois pour toute la synchronisation (les fenêtres de rapport en dépendent).
   */
  plan(cursor: SyncCursor | null, responses: readonly ApiResponse[], now: Date): ApiRequest[];
  map(responses: readonly ApiResponse[], ctx: ParseContext): AdapterImport;
  nextCursor(responses: readonly ApiResponse[], previous: SyncCursor | null, now: Date): SyncCursor;
}

/**
 * Teinte du canal dans l'interface : nom d'un jeton de docs/07 §3 (une teinte froide par canal, jamais chaude).
 * Les écrans la lisent ici ; ils ne testent jamais le nom d'un canal (CLAUDE.md, règle 9).
 */
export type ChannelHue = 'accent' | 'wn';

/** Une étape d'un tutoriel (docs/06 §1) : un verbe, une phrase, et au besoin un lien ou une liste exacte. */
export interface TutorialStep {
  title: string;
  text: string;
  /** Bouton vers la bonne page de la plateforme. */
  link?: { label: string; url: string };
  /** Cases à cocher, avec leur libellé exact chez la plateforme. */
  checklist?: readonly { code: string; label: string; note?: string }[];
}

/** Tutoriel « connecter ton compte » d'un canal qui se connecte par clé (docs/06 §5). */
export interface ConnectTutorial {
  title: string;
  /** À quoi ça sert, quand, sur quel appareil (en tête du tutoriel). */
  purpose: string;
  when: string;
  device: string;
  steps: readonly TutorialStep[];
  /** Début attendu de la clé (aide au collage). */
  keyPrefix: string;
  /** La seule phrase de réassurance sous le champ. */
  reassurance: string;
}

export interface ChannelAdapter {
  id: ChannelId;
  /** Libellé affiché du canal. */
  label: string;
  hue: ChannelHue;
  capabilities: ChannelCapabilities;
  fileKinds: readonly FileKind[];
  /** Reconnaît un fichier d'après son nom, son format et ses en-têtes ; `null` s'il n'est pas de ce canal. */
  detect(probe: FileProbe): FileKind | null;
  /** Lit un fichier reconnu. Lève une `ImportError` (colonne obligatoire absente…) ; jamais d'import à moitié. */
  parse(file: ParsedFile, kind: FileKind, ctx: ParseContext): AdapterImport;
  /** Canal qui se connecte aussi par API. */
  api?: ChannelApi;
  /** Tutoriel de connexion par clé ; présent si et seulement si `api` l'est. */
  connectTutorial?: ConnectTutorial;
}

export type { ImportWarning };

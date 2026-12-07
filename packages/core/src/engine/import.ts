import { channelAdapters } from '../channels/registry';
import type { ApiResponse, ChannelAdapter, FileKind, ParseContext } from '../channels/types';
import { ImportError } from '../errors';
import { sha256Hex } from '../files/hash';
import { probeOf, readTabularFile } from '../files/read';
import { messagesFr } from '../messages/fr';
import { channelImportSchema } from '../model/schemas';
import type { ChannelImport } from '../model/schemas';
import { isValidTimeZone } from '../values/dates';

export interface DetectedFile {
  adapter: ChannelAdapter;
  kind: FileKind;
}

/**
 * Importe un fichier déposé : lecture, détection du canal et du type parmi tous les adaptateurs
 * (l'utilisateur ne choisit jamais le type à la main), lecture par l'adaptateur, validation du modèle commun.
 * Tourne à l'identique dans le navigateur et sur le serveur. Lève une `ImportError` en français.
 */
export async function importFile(
  name: string,
  bytes: Uint8Array,
  ctx: ParseContext,
  adapters: readonly ChannelAdapter[] = channelAdapters,
): Promise<ChannelImport> {
  if (!isValidTimeZone(ctx.timeZone)) {
    throw new ImportError('invalid_context', messagesFr.errors.invalid_context(), {
      details: { timeZone: ctx.timeZone },
    });
  }
  const file = readTabularFile(name, bytes);
  const probe = probeOf(file);
  const detected = adapters
    .map((adapter) => ({ adapter, kind: adapter.detect(probe) }))
    .find((d): d is DetectedFile => d.kind !== null);
  if (!detected) {
    throw new ImportError('unrecognized_file', messagesFr.errors.unrecognized_file(), {
      details: { file: name },
    });
  }
  const parsed = detected.adapter.parse(file, detected.kind, ctx);
  const result: ChannelImport = {
    ...parsed,
    meta: {
      ...parsed.meta,
      channel: detected.adapter.id,
      fileKind: detected.kind.id,
      fileName: name,
      sha256: await sha256Hex(bytes),
    },
  };
  // Frontière fichier → moteur : un adaptateur qui sort du modèle commun est un bogue, pas une erreur utilisateur.
  return channelImportSchema.parse(result);
}

/** Texte stable d'une réponse pour l'empreinte : la même synchronisation rejouée n'est importée qu'une fois. */
function canonical(r: ApiResponse): string {
  return JSON.stringify([r.request, r.status, r.body]);
}

/**
 * Importe les réponses d'une synchronisation par API (docs/04 §3 bis) : même modèle commun, même validation
 * qu'un fichier. Le moteur ne fait aucun appel réseau : les réponses lui sont rendues par les services.
 */
export async function importApiResponses(
  adapter: ChannelAdapter,
  responses: readonly ApiResponse[],
  ctx: ParseContext,
): Promise<ChannelImport> {
  if (!adapter.api) throw new Error(`Le canal ${adapter.id} ne se connecte pas par API.`);
  if (!isValidTimeZone(ctx.timeZone)) {
    throw new ImportError('invalid_context', messagesFr.errors.invalid_context(), {
      details: { timeZone: ctx.timeZone },
    });
  }
  const kind = adapter.fileKinds.find((k) => k.source === 'api');
  if (!kind) throw new Error(`Le canal ${adapter.id} ne déclare pas d'import par API.`);
  const parsed = adapter.api.map(responses, ctx);
  const bytes = new TextEncoder().encode(responses.map(canonical).join('\n'));
  const at = parsed.meta.generatedAt ?? parsed.meta.coversTo;
  return channelImportSchema.parse({
    ...parsed,
    meta: {
      ...parsed.meta,
      channel: adapter.id,
      fileKind: kind.id,
      fileName: `api:${at?.toISOString() ?? 'inconnue'}`,
      sha256: await sha256Hex(bytes),
    },
  });
}

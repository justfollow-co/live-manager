import { channelAdapters } from '../channels/registry';
import type { ChannelAdapter, FileKind, ParseContext } from '../channels/types';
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

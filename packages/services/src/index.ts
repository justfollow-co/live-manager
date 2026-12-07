/**
 * Couche de service : les cas d'usage appelés par l'interface et par l'API /api/v1 (docs/04 §7).
 * Les écrans et les routes passent par ici, jamais par la base directement (CLAUDE.md, règle 10).
 */
import { channelAdapters } from '@live-manager/core';

export const SERVICES_PACKAGE = '@live-manager/services';

/** Canaux proposés au démarrage (identifiant et libellé), lus dans le registre des adaptateurs. */
export function availableChannels(): { id: string; label: string }[] {
  return channelAdapters.map((a) => ({ id: a.id, label: a.label }));
}

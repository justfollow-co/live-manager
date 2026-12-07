import { tiktokShopAdapter } from './tiktok-shop';
import type { ChannelAdapter } from './types';
import { whatnotAdapter } from './whatnot';

/**
 * Liste des adaptateurs de canal (docs/04 §3). Ajouter un canal = un dossier dans `channels/` et une ligne ici.
 * Seul endroit hors des dossiers de canal autorisé à nommer un canal.
 */
export const channelAdapters: readonly ChannelAdapter[] = [tiktokShopAdapter, whatnotAdapter];

export function adapterFor(channel: string): ChannelAdapter | undefined {
  return channelAdapters.find((a) => a.id === channel);
}

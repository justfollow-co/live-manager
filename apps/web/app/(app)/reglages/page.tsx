import { fr } from '@/messages/fr';
import { readChannels, readWorkspace, requireReadyUser } from '@/server/session';
import { SettingsForm } from './settings-form';

export const metadata = { title: `${fr.nav.settings} · ${fr.appName}` };

/** Réglages minimaux de l'étape 4 : nom, TVA, prix d'achat HT ou TTC, canaux et taux de frais saisi. */
export default async function SettingsPage() {
  const user = await requireReadyUser();
  const [workspace, channels] = await Promise.all([readWorkspace(user), readChannels(user)]);
  return <SettingsForm workspace={workspace} channels={channels} />;
}

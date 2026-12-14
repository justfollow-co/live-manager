import { fr } from '@/messages/fr';
import { channelTutorial, readChannels, requireReadyUser } from '@/server/session';
import { Importer, type SourceCard } from './importer';

export const metadata = { title: `${fr.nav.import} · ${fr.appName}` };

/**
 * Importer, version de l'étape 4 : une carte par canal coché. Un canal qui se connecte par clé affiche
 * « à connecter » et son tutoriel (docs/06 §5) ; le collage de la clé et le dépôt des fichiers arrivent à
 * l'étape 5 (vérification des autorisations, première synchronisation, lecteurs de fichiers).
 */
export default async function ImportPage() {
  const user = await requireReadyUser();
  const channels = await readChannels(user);
  const sources: SourceCard[] = channels
    .filter((c) => c.enabled)
    .map((c) => ({
      channel: c.channel,
      label: c.label,
      hue: c.hue,
      connected: c.connection !== null && c.connection.status === 'active',
      tutorial: c.connectable ? channelTutorial(c.channel) : null,
    }));
  return <Importer sources={sources} emailVerified={user.emailVerified} />;
}

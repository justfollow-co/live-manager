import { EmptyState } from '@/components/empty-state';
import { fr } from '@/messages/fr';

export const metadata = { title: `${fr.nav.lives} · ${fr.appName}` };

export default function LivesPage() {
  return <EmptyState text={fr.empty.lives} />;
}

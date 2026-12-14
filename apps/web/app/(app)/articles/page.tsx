import { EmptyState } from '@/components/empty-state';
import { fr } from '@/messages/fr';

export const metadata = { title: `${fr.nav.articles} · ${fr.appName}` };

export default function ArticlesPage() {
  return <EmptyState text={fr.empty.articles} />;
}

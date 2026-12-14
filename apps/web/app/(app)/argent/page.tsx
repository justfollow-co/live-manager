import { EmptyState } from '@/components/empty-state';
import { fr } from '@/messages/fr';

export const metadata = { title: `${fr.nav.money} · ${fr.appName}` };

export default function MoneyPage() {
  return <EmptyState text={fr.empty.money} />;
}

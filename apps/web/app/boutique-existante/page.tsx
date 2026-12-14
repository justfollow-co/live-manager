import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { formatDate } from '@/lib/format';
import { fr } from '@/messages/fr';
import { accountState, requireUser, ROUTES } from '@/server/session';
import { ReviewForm } from './review-form';

export const metadata: Metadata = { title: fr.appName };

/** Décision A, cas c : rien d'autre n'est accessible tant que le choix n'est pas fait. */
export default async function ReviewPage() {
  const user = await requireUser();
  const state = await accountState(user);
  if (state.kind !== 'review') redirect(ROUTES.home);
  return <ReviewForm date={formatDate(state.workspaceCreatedAt, state.timezone)} />;
}

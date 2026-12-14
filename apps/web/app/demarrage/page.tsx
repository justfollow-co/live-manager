import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { fr } from '@/messages/fr';
import {
  accountState,
  availableChannels,
  readChannels,
  readWorkspace,
  requireUser,
  ROUTES,
} from '@/server/session';
import { Onboarding, type OnboardingStart } from './onboarding';

export const metadata: Metadata = { title: fr.appName };

/** Démarrage en trois questions (docs/01 §7.1) ; on reprend à la question où l'on s'était arrêté. */
export default async function OnboardingPage() {
  const user = await requireUser();
  const state = await accountState(user);
  if (state.kind === 'review') redirect(ROUTES.review);
  if (state.kind === 'ready') redirect(ROUTES.home);

  const channels = availableChannels();
  let start: OnboardingStart = { step: 0, name: '', chosen: [], exists: false };
  if (state.step !== 'name') {
    const [workspace, saved] = await Promise.all([readWorkspace(user), readChannels(user)]);
    start = {
      step: state.step === 'channels' ? 1 : 2,
      name: workspace.name,
      chosen: saved.filter((c) => c.enabled).map((c) => c.channel),
      exists: true,
    };
  }
  return <Onboarding channels={channels} start={start} />;
}

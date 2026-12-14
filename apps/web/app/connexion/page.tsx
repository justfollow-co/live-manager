import type { Metadata } from 'next';
import { redirectIfSignedIn } from '@/server/session';
import { fr } from '@/messages/fr';
import { SignInForm } from './sign-in-form';

export const metadata: Metadata = { title: `${fr.signIn.title} · ${fr.appName}` };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await redirectIfSignedIn();
  const params = await searchParams;
  return <SignInForm passwordChanged={params.motdepasse === 'change'} />;
}

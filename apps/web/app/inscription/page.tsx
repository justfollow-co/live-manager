import type { Metadata } from 'next';
import { redirectIfSignedIn } from '@/server/session';
import { fr } from '@/messages/fr';
import { SignUpForm } from './sign-up-form';

export const metadata: Metadata = { title: `${fr.signUp.title} · ${fr.appName}` };

export default async function SignUpPage() {
  await redirectIfSignedIn();
  return <SignUpForm />;
}

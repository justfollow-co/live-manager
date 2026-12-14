import type { Metadata } from 'next';
import { fr } from '@/messages/fr';
import { ForgotForm } from './forgot-form';

export const metadata: Metadata = { title: `${fr.forgot.title} · ${fr.appName}` };

/** Toujours accessible, y compris pendant un blocage de la connexion. */
export default function ForgotPage() {
  return <ForgotForm />;
}

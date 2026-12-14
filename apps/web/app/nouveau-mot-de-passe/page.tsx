import type { Metadata } from 'next';
import { fr } from '@/messages/fr';
import { LinkResetForm } from './link-reset-form';

/** Le jeton vit dans le fragment (#jeton=…) : jamais dans un journal ; aucun Referer ne part de cette page. */
export const metadata: Metadata = {
  title: `${fr.resetLink.title} · ${fr.appName}`,
  referrer: 'no-referrer',
};

export default function LinkResetPage() {
  return <LinkResetForm />;
}

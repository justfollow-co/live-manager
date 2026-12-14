'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { Brand } from '@/components/brand';
import { Field, FormError, Screen, ScreenTitle } from '@/components/form';
import { resetError } from '@/lib/auth-messages';
import { send } from '@/lib/http';
import { fr } from '@/messages/fr';

/**
 * Page du bouton de l'e-mail. Le jeton est lu dans le fragment, puis effacé de la barre d'adresse (ni
 * historique ni copie d'écran) ; il part par POST avec le nouveau mot de passe. Aucune session n'est ouverte :
 * on se connecte ensuite avec le nouveau mot de passe.
 */
/** Jeton lu une fois au chargement ; `undefined` tant que la page n'a pas lu l'adresse (rendu serveur). */
let captured: string | null | undefined;

function readToken(): string | null {
  if (captured === undefined) {
    captured = new URLSearchParams(window.location.hash.slice(1)).get('jeton');
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
  }
  return captured;
}

const noSubscription = () => () => {};

export function LinkResetForm() {
  const router = useRouter();
  const token = useSyncExternalStore(noSubscription, readToken, () => undefined);
  const [refused, setRefused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = token !== undefined;
  const missing = token === null || refused;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const newPassword = String(new FormData(event.currentTarget).get('password') ?? '');
    setError(null);
    if (newPassword.length < 8) return setError(fr.errors.passwordTooShort);
    setBusy(true);
    const reply = await send('POST', '/api/auth/password-reset/link', {
      token,
      newPassword,
    });
    if (!reply.ok) {
      const message = resetError(reply, 'link');
      setError(message);
      if (message === fr.errors.linkInvalid) setRefused(true);
      setBusy(false);
      return;
    }
    captured = null;
    router.replace('/connexion?motdepasse=change');
  }

  return (
    <Screen>
      <Brand />
      <ScreenTitle>{fr.resetLink.title}</ScreenTitle>
      {missing ? (
        <>
          <FormError>{fr.errors.linkInvalid}</FormError>
          <Link className="btn btn-pri btn-lg" href="/mot-de-passe-oublie">
            {fr.resetLink.askAgain}
          </Link>
        </>
      ) : (
        <form method="post" onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field label={fr.common.newPassword} hint={fr.common.passwordHint}>
            <input
              className="field"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </Field>
          <FormError>{error}</FormError>
          <button className="btn btn-pri btn-lg" type="submit" disabled={busy || !ready}>
            {fr.resetLink.submit}
          </button>
        </form>
      )}
    </Screen>
  );
}

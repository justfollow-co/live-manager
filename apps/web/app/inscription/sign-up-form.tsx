'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Brand } from '@/components/brand';
import { Field, FormError, Screen, ScreenTitle } from '@/components/form';
import { signInError, signUpError } from '@/lib/auth-messages';
import { send } from '@/lib/http';
import { fr } from '@/messages/fr';

/**
 * Inscription puis connexion (décision A : on entre tout de suite, l'adresse reste à confirmer). La réponse de
 * l'inscription est la même qu'un compte existe ou non ; si la connexion échoue ensuite, l'écran affiche le
 * message de connexion habituel et le lien « mot de passe oublié », jamais « ce compte existe déjà ».
 */
export function SignUpForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [showForgot, setShowForgot] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    setBusy(true);
    setError(null);
    setShowForgot(false);
    const fail = (message: string, forgot = false) => {
      setError(message);
      setShowForgot(forgot);
      setBusy(false);
    };
    if (password.length < 8) return fail(fr.errors.passwordTooShort);

    const signUp = await send('POST', '/api/auth/sign-up/email', { email, password, name: '' });
    if (!signUp.ok) return fail(signUpError(signUp));
    const signIn = await send('POST', '/api/auth/sign-in/email', { email, password });
    if (!signIn.ok) return fail(signInError(signIn), true);
    await send('POST', '/api/auth/email-otp/send-verification-otp', {
      email,
      type: 'email-verification',
    });
    router.replace('/');
    router.refresh();
  }

  return (
    <Screen>
      <Brand />
      <ScreenTitle>{fr.signUp.title}</ScreenTitle>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label={fr.common.email}>
          <input className="field" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label={fr.common.password} hint={fr.common.passwordHint}>
          <input
            className="field"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
          />
        </Field>
        {error ? (
          <FormError>
            {error}
            {showForgot ? (
              <>
                {' '}
                <Link className="link" href="/mot-de-passe-oublie">
                  {fr.signIn.forgot}
                </Link>
              </>
            ) : null}
          </FormError>
        ) : null}
        <button className="btn btn-pri btn-lg" type="submit" disabled={busy}>
          {fr.signUp.submit}
        </button>
      </form>
      <p className="m-0 text-sm text-ink-2">
        {fr.signUp.haveAccount}{' '}
        <Link className="link" href="/connexion">
          {fr.signUp.signIn}
        </Link>
      </p>
    </Screen>
  );
}

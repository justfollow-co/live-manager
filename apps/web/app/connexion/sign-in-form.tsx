'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Brand } from '@/components/brand';
import { Field, FormError, Screen, ScreenTitle } from '@/components/form';
import { signInError } from '@/lib/auth-messages';
import { send } from '@/lib/http';
import { fr } from '@/messages/fr';

export function SignInForm({ passwordChanged }: { passwordChanged: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    const reply = await send('POST', '/api/auth/sign-in/email', {
      email: String(form.get('email') ?? ''),
      password: String(form.get('password') ?? ''),
    });
    if (!reply.ok) {
      setError(signInError(reply));
      setBusy(false);
      return;
    }
    router.replace('/');
    router.refresh();
  }

  return (
    <Screen>
      <Brand />
      <ScreenTitle>{fr.signIn.title}</ScreenTitle>
      {passwordChanged && !error ? (
        <div role="status" className="chip chip-ok self-start">
          {fr.signIn.passwordChanged}
        </div>
      ) : null}
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label={fr.common.email}>
          <input className="field" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label={fr.common.password}>
          <input
            className="field"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </Field>
        <FormError>{error}</FormError>
        <button className="btn btn-pri btn-lg" type="submit" disabled={busy}>
          {fr.signIn.submit}
        </button>
      </form>
      <div className="flex flex-col gap-2 text-sm">
        <Link className="link self-start" href="/mot-de-passe-oublie">
          {fr.signIn.forgot}
        </Link>
        <p className="m-0 text-ink-2">
          {fr.signIn.noAccount}{' '}
          <Link className="link" href="/inscription">
            {fr.signIn.signUp}
          </Link>
        </p>
      </div>
    </Screen>
  );
}

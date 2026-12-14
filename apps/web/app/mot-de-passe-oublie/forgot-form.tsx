'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Brand } from '@/components/brand';
import { Field, FormError, Screen, ScreenTitle } from '@/components/form';
import { Icon } from '@/components/icons';
import { plainError, resetError } from '@/lib/auth-messages';
import { send } from '@/lib/http';
import { fr } from '@/messages/fr';

const RESEND_AFTER_SECONDS = 60;

/**
 * « Mot de passe oublié » : l'e-mail contient un bouton (lien à jeton long) et un code à 6 chiffres. L'écran
 * présente le bouton en premier, le code en second. L'adresse reste dans la page : jamais dans l'adresse URL.
 */
export function ForgotForm() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function request(address: string) {
    const reply = await send('POST', '/api/auth/email-otp/request-password-reset', {
      email: address,
    });
    if (!reply.ok) {
      setError(plainError(reply));
      return false;
    }
    setWait(RESEND_AFTER_SECONDS);
    return true;
  }

  async function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const address = String(new FormData(event.currentTarget).get('email') ?? '').trim();
    setBusy(true);
    setError(null);
    if (await request(address)) setEmail(address);
    setBusy(false);
  }

  async function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    setError(null);
    if (password.length < 8) return setError(fr.errors.passwordTooShort);
    setBusy(true);
    const reply = await send('POST', '/api/auth/email-otp/reset-password', {
      email,
      otp: String(form.get('code') ?? '').trim(),
      password,
    });
    if (!reply.ok) {
      setError(resetError(reply, 'code'));
      setBusy(false);
      return;
    }
    router.replace('/connexion?motdepasse=change');
  }

  async function resend() {
    if (!email) return;
    setError(null);
    setResent(await request(email));
  }

  if (!email) {
    return (
      <Screen>
        <Brand />
        <ScreenTitle>{fr.forgot.title}</ScreenTitle>
        <p className="m-0 text-ink-2">{fr.forgot.intro}</p>
        <form method="post" onSubmit={submitEmail} className="flex flex-col gap-4" noValidate>
          <Field label={fr.common.email}>
            <input className="field" name="email" type="email" autoComplete="email" required />
          </Field>
          <FormError>{error}</FormError>
          <button className="btn btn-pri btn-lg" type="submit" disabled={busy}>
            {fr.forgot.submit}
          </button>
        </form>
        <Link className="link self-start text-sm" href="/connexion">
          {fr.forgot.backToSignIn}
        </Link>
      </Screen>
    );
  }

  return (
    <Screen>
      <Brand />
      <ScreenTitle>{fr.forgot.sentTitle}</ScreenTitle>
      <div className="card flex flex-col gap-2 p-5">
        <div className="flex items-start gap-2 font-medium">
          <span className="mt-0.5">
            <Icon name="mail" />
          </span>
          <span className="min-w-0 break-words">{fr.forgot.sentTo(email)}</span>
        </div>
        <p className="m-0 text-ink-2">{fr.forgot.button}</p>
      </div>
      <form method="post" onSubmit={submitCode} className="flex flex-col gap-4" noValidate>
        <h2 className="m-0 text-[15px] font-semibold">{fr.forgot.orCode}</h2>
        <Field label={fr.common.code}>
          <input
            className="field tracking-[0.3em]"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
          />
        </Field>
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
        <button className="btn btn-pri btn-lg" type="submit" disabled={busy}>
          {fr.forgot.submitCode}
        </button>
      </form>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button className="btn" type="button" onClick={resend} disabled={wait > 0}>
          {resent && wait > 0 ? fr.forgot.resent : fr.forgot.resend}
          {wait > 0 ? <span className="text-muted tabular-nums">{wait} s</span> : null}
        </button>
        <button
          className="link"
          type="button"
          onClick={() => {
            setEmail(null);
            setError(null);
          }}
        >
          {fr.forgot.otherAddress}
        </button>
      </div>
    </Screen>
  );
}

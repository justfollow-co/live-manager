'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Icon } from '@/components/icons';
import { plainError } from '@/lib/auth-messages';
import { send } from '@/lib/http';
import { fr } from '@/messages/fr';

const RESEND_AFTER_SECONDS = 60;

/** « Confirme ton e-mail » : le code reçu à l'inscription, et « Renvoyer le code » (une fois par minute). */
export function ConfirmEmail({ email }: { email: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const otp = String(new FormData(event.currentTarget).get('code') ?? '').trim();
    setBusy(true);
    setError(null);
    const reply = await send('POST', '/api/auth/email-otp/verify-email', { email, otp });
    setBusy(false);
    if (!reply.ok) {
      setError(reply.status === 429 ? fr.errors.tooMany : fr.errors.wrongCode);
      return;
    }
    router.refresh();
  }

  async function resend() {
    setError(null);
    const reply = await send('POST', '/api/auth/email-otp/send-verification-otp', {
      email,
      type: 'email-verification',
    });
    if (!reply.ok) return setError(plainError(reply));
    setSent(true);
    setWait(RESEND_AFTER_SECONDS);
  }

  return (
    <form
      method="post"
      onSubmit={confirm}
      className="flex flex-wrap items-center gap-2.5 px-5 pt-3 pb-[18px]"
      noValidate
    >
      <span className="flex min-w-0 basis-full items-center gap-2 font-medium desk:basis-auto">
        <span className="grid size-6 flex-none place-items-center rounded-lg bg-[color-mix(in_srgb,var(--warn)_18%,transparent)] text-warn-ink">
          <Icon name="mail" />
        </span>
        {fr.home.confirmEmail}
      </span>
      <span className="hidden flex-1 desk:block" />
      <input
        className="field h-8 w-[120px] rounded-[10px] px-3 text-sm tracking-[0.25em]"
        name="code"
        aria-label={fr.common.code}
        placeholder="000000"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        required
      />
      <button className="btn" type="submit" disabled={busy}>
        {fr.home.confirm}
      </button>
      <button className="btn" type="button" onClick={resend} disabled={wait > 0}>
        {sent && wait > 0 ? fr.home.codeSent : fr.home.resendCode}
        {wait > 0 ? <span className="text-muted tabular-nums">{wait} s</span> : null}
      </button>
      {error ? (
        <p role="alert" className="m-0 basis-full text-[13px] text-down">
          {error}
        </p>
      ) : null}
    </form>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Brand } from '@/components/brand';
import { FormError, Screen, ScreenTitle } from '@/components/form';
import { plainError } from '@/lib/auth-messages';
import { send } from '@/lib/http';
import { fr } from '@/messages/fr';

type Decision = 'keep' | 'restart';

export function ReviewForm({ date }: { date: string }) {
  const router = useRouter();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!decision) return setError(fr.review.pick);
    setBusy(true);
    setError(null);
    const reply = await send('POST', '/api/v1/workspace/review', { decision });
    if (!reply.ok) {
      setError(plainError(reply));
      setBusy(false);
      return;
    }
    router.replace('/');
    router.refresh();
  }

  const option = (value: Decision, label: string, hint: string) => (
    <button
      type="button"
      className="choice"
      aria-pressed={decision === value}
      onClick={() => setDecision(value)}
    >
      {label}
      <small>{hint}</small>
    </button>
  );

  return (
    <Screen>
      <Brand />
      <ScreenTitle>{fr.review.title(date)}</ScreenTitle>
      <div className="grid gap-3 desk:grid-cols-2">
        {option('keep', fr.review.keep, fr.review.keepHint)}
        {option('restart', fr.review.restart, fr.review.restartHint)}
      </div>
      <FormError>{error}</FormError>
      <button className="btn btn-pri btn-lg" type="button" onClick={submit} disabled={busy}>
        {fr.review.submit}
      </button>
    </Screen>
  );
}

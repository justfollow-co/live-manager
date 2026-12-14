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
    if (!decision) return;
    setBusy(true);
    setError(null);
    const reply = await send('POST', '/api/v1/workspace/review', { decision });
    if (!reply.ok) {
      setError(plainError(reply));
      setBusy(false);
      return;
    }
    router.replace('/');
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
      {/* Aucun choix à l'arrivée : bouton désactivé. « Tout effacer » dit ce qu'il fait, en style destructif. */}
      <button
        className={`btn btn-lg ${decision === 'restart' ? 'btn-danger' : 'btn-pri'}`}
        type="button"
        onClick={submit}
        disabled={busy || decision === null}
      >
        {decision === 'restart' ? fr.review.erase : fr.review.submit}
      </button>
    </Screen>
  );
}

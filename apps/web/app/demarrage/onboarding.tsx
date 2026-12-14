'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ChannelHue } from '@live-manager/services';
import { Brand } from '@/components/brand';
import { FormError, Screen, ScreenTitle } from '@/components/form';
import { Icon } from '@/components/icons';
import { plainError } from '@/lib/auth-messages';
import { send } from '@/lib/http';
import { fr } from '@/messages/fr';

export type OnboardingStart = { step: 0 | 1 | 2; name: string; chosen: string[]; exists: boolean };
type Channel = { id: string; label: string; hue: ChannelHue; connectable: boolean };

const t = fr.onboarding;

export function Onboarding({ channels, start }: { channels: Channel[]; start: OnboardingStart }) {
  const router = useRouter();
  const [step, setStep] = useState(start.step);
  const [name, setName] = useState(start.name);
  const [exists, setExists] = useState(start.exists);
  const [chosen, setChosen] = useState<Set<string>>(new Set(start.chosen));
  const [vat, setVat] = useState<boolean | null>(null);
  const [ht, setHt] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titles = useRef<HTMLDivElement>(null);

  // Au clavier : à chaque question, le focus va sur son champ (première question) ou sur la question elle-même.
  // Posé dans un effet, donc après la gestion de la navigation par Next (`autoFocus` ne suffit pas).
  useEffect(() => {
    const root = titles.current;
    root?.querySelector<HTMLElement>(step === 0 ? '#shop-name' : 'h1')?.focus();
  }, [step]);

  async function run(action: () => Promise<boolean>) {
    setBusy(true);
    setError(null);
    const done = await action();
    setBusy(false);
    return done;
  }

  const fail = (message: string) => {
    setError(message);
    return false;
  };

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await run(async () => {
      const value = String(new FormData(event.currentTarget).get('name') ?? '').trim();
      setName(value);
      if (!value) return fail(fr.errors.emptyName);
      let reply = exists
        ? await send('PATCH', '/api/v1/workspace', { name: value })
        : await send('POST', '/api/v1/workspace', {
            name: value,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          });
      if (reply.code === 'workspace_exists') {
        reply = await send('PATCH', '/api/v1/workspace', { name: value });
      }
      if (!reply.ok) return fail(plainError(reply));
      setExists(true);
      return true;
    });
    if (ok) setStep(1);
  }

  async function saveChannels() {
    const ok = await run(async () => {
      if (chosen.size === 0) return fail(fr.errors.noChannel);
      const reply = await send('POST', '/api/v1/onboarding/channels', { channels: [...chosen] });
      return reply.ok || fail(plainError(reply));
    });
    if (ok) setStep(2);
  }

  async function saveVat() {
    const ok = await run(async () => {
      if (vat === null || ht === null) return fail(fr.errors.answerBoth);
      const reply = await send('POST', '/api/v1/onboarding/vat', {
        vatRegistered: vat,
        purchasePricesIncludeVat: !ht,
      });
      return reply.ok || fail(plainError(reply));
    });
    if (ok) {
      router.replace('/importer');
    }
  }

  const toggle = (id: string) =>
    setChosen((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const footer = (primary: ReactNode) => (
    <div className="flex items-center gap-2.5">
      {step > 0 ? (
        <button
          type="button"
          className="btn btn-lg px-4"
          aria-label={fr.common.back}
          onClick={() => {
            setError(null);
            setStep((s) => (s === 2 ? 1 : 0));
          }}
        >
          <Icon name="back" />
        </button>
      ) : null}
      {primary}
    </div>
  );

  return (
    <Screen>
      <div ref={titles} className="contents">
        <Brand />
        <div
          className="flex gap-1.5"
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={3}
          aria-valuenow={step + 1}
          aria-label={t.progress(step + 1)}
        >
          {[0, 1, 2].map((i) => (
            <i
              key={i}
              className={`h-1 w-7 rounded-sm ${i <= step ? 'bg-ink' : 'bg-line-strong'}`}
            />
          ))}
        </div>

        {step === 0 ? (
          <form method="post" onSubmit={saveName} className="flex flex-col gap-[22px]" noValidate>
            <ScreenTitle>
              <label htmlFor="shop-name">{t.nameTitle}</label>
            </ScreenTitle>
            <input
              id="shop-name"
              className="field field-lg"
              placeholder={t.namePlaceholder}
              autoComplete="organization"
              maxLength={80}
              name="name"
              defaultValue={name}
            />
            <FormError>{error}</FormError>
            {footer(
              <button className="btn btn-pri btn-lg flex-1" type="submit" disabled={busy}>
                {fr.common.continue}
              </button>,
            )}
          </form>
        ) : null}

        {step === 1 ? (
          <>
            <ScreenTitle>{t.channelsTitle}</ScreenTitle>
            <div className="grid gap-3 desk:grid-cols-2">
              {channels.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="choice"
                  aria-pressed={chosen.has(c.id)}
                  onClick={() => toggle(c.id)}
                >
                  <span className="flex items-center gap-2">
                    <i className="cdot" style={{ background: `var(--${c.hue})` }} />
                    {c.label}
                  </span>
                  <small>{c.connectable ? t.channelByKey : t.channelByFile}</small>
                </button>
              ))}
            </div>
            <p className="m-0 text-muted">{t.channelsLater}</p>
            <FormError>{error}</FormError>
            {footer(
              <button
                className="btn btn-pri btn-lg flex-1"
                type="button"
                onClick={saveChannels}
                disabled={busy || chosen.size === 0}
              >
                {fr.common.continue}
              </button>,
            )}
          </>
        ) : null}

        {step === 2 ? (
          <>
            <ScreenTitle>{t.vatTitle}</ScreenTitle>
            <div className="grid gap-3 desk:grid-cols-2">
              <button
                type="button"
                className="choice"
                aria-pressed={vat === true}
                onClick={() => setVat(true)}
              >
                {t.vatYes}
                <small>{t.vatYesHint}</small>
              </button>
              <button
                type="button"
                className="choice"
                aria-pressed={vat === false}
                onClick={() => setVat(false)}
              >
                {t.vatNo}
                <small>{t.vatNoHint}</small>
              </button>
            </div>
            <h2 className="m-0 text-xl font-semibold tracking-[-0.03em]">{t.pricesTitle}</h2>
            <div className="grid gap-3 desk:grid-cols-2">
              <button
                type="button"
                className="choice"
                aria-pressed={ht === true}
                onClick={() => setHt(true)}
              >
                {t.pricesHt}
                <small>{t.pricesHtHint}</small>
              </button>
              <button
                type="button"
                className="choice"
                aria-pressed={ht === false}
                onClick={() => setHt(false)}
              >
                {t.pricesTtc}
                <small>{t.pricesTtcHint}</small>
              </button>
            </div>
            <FormError>{error}</FormError>
            {footer(
              <button
                className="btn btn-pri btn-lg flex-1"
                type="button"
                onClick={saveVat}
                disabled={busy}
              >
                {t.done}
              </button>,
            )}
          </>
        ) : null}
      </div>
    </Screen>
  );
}

'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { ChannelView, WorkspaceView } from '@live-manager/services';
import { Field, FormError } from '@/components/form';
import { plainError } from '@/lib/auth-messages';
import { bpToPercentInput, percentInputToBp } from '@/lib/format';
import { send } from '@/lib/http';
import { fr } from '@/messages/fr';

const t = fr.settings;

type ChannelDraft = { channel: string; label: string; hue: string; enabled: boolean; fee: string };

function Segmented<T extends string | boolean>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card flex flex-col gap-4 p-5">
      <h2 className="m-0 text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 desk:flex-row desk:items-center desk:justify-between">
      <span className="label">{label}</span>
      {children}
    </div>
  );
}

export function SettingsForm({
  workspace,
  channels,
}: {
  workspace: WorkspaceView;
  channels: ChannelView[];
}) {
  const router = useRouter();
  const [name, setName] = useState(workspace.name);
  const [vat, setVat] = useState(workspace.vatRegistered);
  const [vatRate, setVatRate] = useState(bpToPercentInput(workspace.vatRateBp));
  const [includeVat, setIncludeVat] = useState(workspace.purchasePricesIncludeVat);
  const [drafts, setDrafts] = useState<ChannelDraft[]>(
    channels.map((c) => ({
      channel: c.channel,
      label: c.label,
      hue: c.hue,
      enabled: c.enabled,
      fee: bpToPercentInput(c.manualFeeRateBp),
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const edit = (channel: string, patch: Partial<ChannelDraft>) => {
    setSaved(false);
    setDrafts((list) => list.map((d) => (d.channel === channel ? { ...d, ...patch } : d)));
  };

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    if (!name.trim()) return setError(fr.errors.emptyName);
    const rateBp = percentInputToBp(vatRate);
    if (vat && (rateBp === undefined || rateBp === null)) return setError(fr.errors.invalidPercent);
    const fees = drafts.map((d) => ({ draft: d, bp: percentInputToBp(d.fee) }));
    if (fees.some((f) => f.bp === undefined)) return setError(fr.errors.invalidPercent);
    if (!drafts.some((d) => d.enabled)) return setError(fr.errors.noChannel);

    setBusy(true);
    const replies = [
      await send('PATCH', '/api/v1/workspace', {
        name: name.trim(),
        ...(vat !== null && { vatRegistered: vat }),
        ...(vat && typeof rateBp === 'number' && { vatRateBp: rateBp }),
        ...(includeVat !== null && { purchasePricesIncludeVat: includeVat }),
      }),
    ];
    for (const { draft, bp } of fees) {
      replies.push(
        await send('PUT', `/api/v1/channels/${draft.channel}`, {
          enabled: draft.enabled,
          manualFeeRateBp: bp ?? null,
        }),
      );
    }
    setBusy(false);
    const failed = replies.find((r) => !r.ok);
    if (failed) return setError(plainError(failed));
    setSaved(true);
    router.refresh();
  }

  return (
    <form method="post" onSubmit={save} className="flex max-w-[720px] flex-col gap-4" noValidate>
      <Section title={t.shop}>
        <Field label={t.name}>
          <input
            className="field"
            value={name}
            maxLength={80}
            onChange={(e) => {
              setName(e.target.value);
              setSaved(false);
            }}
          />
        </Field>
      </Section>

      <Section title={t.vat}>
        <Row label={t.vatQuestion}>
          <Segmented
            label={t.vatQuestion}
            value={vat}
            options={[
              { value: true, label: t.yes },
              { value: false, label: t.no },
            ]}
            onChange={(v) => {
              setVat(v);
              setSaved(false);
            }}
          />
        </Row>
        {vat ? (
          <Row label={t.vatRate}>
            <input
              className="field h-9 w-24 rounded-[10px] text-right text-sm tabular-nums"
              inputMode="decimal"
              aria-label={t.vatRate}
              value={vatRate}
              onChange={(e) => {
                setVatRate(e.target.value);
                setSaved(false);
              }}
            />
          </Row>
        ) : null}
        <Row label={t.prices}>
          <Segmented
            label={t.prices}
            value={includeVat}
            options={[
              { value: false, label: t.ht },
              { value: true, label: t.ttc },
            ]}
            onChange={(v) => {
              setIncludeVat(v);
              setSaved(false);
            }}
          />
        </Row>
      </Section>

      <Section title={t.channels}>
        {drafts.map((d) => (
          <div
            key={d.channel}
            className="flex flex-col gap-3 border-t border-line pt-4 first-of-type:border-t-0 first-of-type:pt-0"
          >
            <label className="flex items-center gap-2.5">
              <input
                type="checkbox"
                className="size-4 accent-[var(--accent)]"
                checked={d.enabled}
                onChange={(e) => edit(d.channel, { enabled: e.target.checked })}
              />
              <i className="cdot" style={{ background: `var(--${d.hue})` }} />
              <span className="font-medium">{d.label}</span>
              <span className="text-[13px] text-muted">· {t.sellHere}</span>
            </label>
            {d.enabled ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-col gap-2 desk:flex-row desk:items-center desk:justify-between">
                  <span className="text-[13px] text-ink-2">{t.feeQuestion(d.label)}</span>
                  <span className="flex items-center gap-2">
                    <input
                      className="field h-9 w-24 rounded-[10px] text-right text-sm tabular-nums"
                      inputMode="decimal"
                      aria-label={t.feeQuestion(d.label)}
                      placeholder="—"
                      value={d.fee}
                      onChange={(e) => edit(d.channel, { fee: e.target.value })}
                    />
                    <span className="text-[13px] text-muted">{t.feeUnit}</span>
                  </span>
                </div>
                <span className="text-xs text-muted">{t.feeHint}</span>
              </div>
            ) : null}
          </div>
        ))}
      </Section>

      <FormError>{error}</FormError>
      <div className="flex items-center gap-3">
        <button className="btn btn-pri" type="submit" disabled={busy}>
          {fr.common.save}
        </button>
        {saved ? (
          <span role="status" className="chip chip-ok">
            {fr.common.saved}
          </span>
        ) : null}
      </div>
    </form>
  );
}

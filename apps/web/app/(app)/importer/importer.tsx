'use client';

import Link from 'next/link';
import { useId, useState } from 'react';
import type { ChannelHue, ConnectTutorial } from '@live-manager/services';
import { Icon } from '@/components/icons';
import { fr } from '@/messages/fr';

export type SourceCard = {
  channel: string;
  label: string;
  hue: ChannelHue;
  connected: boolean;
  tutorial: ConnectTutorial | null;
};

const t = fr.importer;

export function Importer({
  sources,
  emailVerified,
}: {
  sources: SourceCard[];
  emailVerified: boolean;
}) {
  // Le tutoriel s'ouvre tout seul quand un canal coché n'est pas encore relié (docs/06 §1).
  const [open, setOpen] = useState<string | null>(
    sources.find((s) => s.tutorial && !s.connected)?.channel ?? null,
  );
  const current = sources.find((s) => s.channel === open && s.tutorial);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 desk:grid-cols-2">
        {sources.map((source) => (
          <section key={source.channel} className="card flex flex-col gap-3 p-[18px]">
            <div className="flex items-center gap-2.5">
              <i className="cdot" style={{ background: `var(--${source.hue})` }} />
              <h2 className="m-0 text-[15px] font-semibold tracking-[-0.01em]">{source.label}</h2>
              <span className="flex-1" />
              {source.connected ? (
                <span className="chip chip-ok">{t.connected}</span>
              ) : source.tutorial ? (
                <span className="chip chip-warn">{t.toConnect}</span>
              ) : (
                <span className="chip">{t.toImport}</span>
              )}
            </div>
            {source.tutorial ? (
              <button
                type="button"
                className="btn self-start"
                aria-expanded={open === source.channel}
                onClick={() => setOpen(open === source.channel ? null : source.channel)}
              >
                {t.connect}
              </button>
            ) : (
              <div className="flex items-center gap-2 text-[13px] text-muted">
                <Icon name="import" />
                {t.filesSoon}
                <span className="chip">{fr.common.soon}</span>
              </div>
            )}
          </section>
        ))}
      </div>
      {current?.tutorial ? (
        <Tutorial
          tutorial={current.tutorial}
          hue={current.hue}
          emailVerified={emailVerified}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </div>
  );
}

function Tutorial({
  tutorial,
  hue,
  emailVerified,
  onClose,
}: {
  tutorial: ConnectTutorial;
  hue: ChannelHue;
  emailVerified: boolean;
  onClose: () => void;
}) {
  const keyId = useId();
  return (
    <section className="card" aria-labelledby={`${keyId}-h`}>
      <div className="flex flex-wrap items-start gap-3 px-5 pt-[18px]">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={`${keyId}-h`} className="m-0 text-[15px] font-semibold tracking-[-0.01em]">
            {tutorial.title}
          </h2>
          <p className="m-0 text-[13px] text-ink-2">{tutorial.purpose}</p>
          <p className="m-0 text-xs text-muted">
            {tutorial.when} · {tutorial.device}
          </p>
        </div>
        <span className="flex-1" />
        <button type="button" className="btn px-2" aria-label={t.close} onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <ol className="m-0 flex list-none flex-col gap-4 p-5">
        {tutorial.steps.map((step, index) => (
          <li key={step.title} className="flex gap-3">
            <span
              className="grid size-6 flex-none place-items-center rounded-full text-xs font-semibold tabular-nums"
              style={{
                background: `color-mix(in srgb, var(--${hue}) 14%, transparent)`,
                color: `var(--${hue})`,
              }}
            >
              {index + 1}
            </span>
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="font-medium">{step.title}</span>
              <span className="text-[13px] text-ink-2">{step.text}</span>
              {step.checklist ? (
                <ul className="m-0 flex list-none flex-col gap-1 rounded-xl bg-soft p-3">
                  {step.checklist.map((item) => (
                    <li
                      key={item.code}
                      className="flex flex-wrap items-baseline gap-x-2 text-[13px]"
                    >
                      <code className="font-mono text-[12px] font-medium">{item.code}</code>
                      <span className="text-ink-2">{item.label}</span>
                      {item.note ? <span className="text-muted">({item.note})</span> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {step.link ? (
                <a
                  className="btn self-start"
                  href={step.link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {step.link.label}
                  <Icon name="external" />
                </a>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-2 border-t border-line p-5">
        <label htmlFor={keyId} className="label flex items-center gap-2">
          {t.keyLabel}
          <span className="chip">{fr.common.soon}</span>
        </label>
        <div className="flex flex-col gap-2 desk:flex-row">
          <input
            id={keyId}
            className="field font-mono desk:flex-1"
            placeholder={`${tutorial.keyPrefix}…`}
            autoComplete="off"
            spellCheck={false}
            disabled
          />
          <button
            type="button"
            className="btn btn-pri h-12 rounded-[14px] px-5 text-[15px]"
            disabled
          >
            {t.keySubmit}
          </button>
        </div>
        <span className="text-xs text-muted">{t.keyStartsWith(tutorial.keyPrefix)}</span>
        {emailVerified ? null : (
          <div className="note flex flex-wrap items-center gap-2">
            {t.verifyFirst}
            <Link className="link" href="/">
              {t.verifyLink}
            </Link>
          </div>
        )}
        <p className="m-0 text-[13px] text-ink-2">{tutorial.reassurance}</p>
      </div>
    </section>
  );
}

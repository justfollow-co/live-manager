'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { initial } from '@/lib/format';
import { send } from '@/lib/http';
import { fr } from '@/messages/fr';
import { Icon } from './icons';

function toggleTheme() {
  const root = document.documentElement;
  const current =
    root.dataset.theme ??
    (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = current === 'dark' ? 'light' : 'dark';
  root.dataset.theme = next;
  try {
    localStorage.setItem('lm-theme', next);
  } catch {
    // stockage refusé : le thème vaut pour cette page seulement
  }
}

/** Menu du compte : Réglages, Thème, Se déconnecter. Dans la barre latérale ou, sur téléphone, en haut. */
export function AccountMenu({
  shopName,
  placement,
}: {
  shopName: string;
  placement: 'side' | 'top';
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  // À l'ouverture, le focus va sur le premier choix (menu ARIA).
  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open]);

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => {
      event.preventDefault();
      list[(i + list.length) % list.length]?.focus();
    };
    if (event.key === 'ArrowDown') go(index + 1);
    else if (event.key === 'ArrowUp') go(index - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(list.length - 1);
    else if (event.key === 'Tab') setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus(); // le focus revient sur le bouton du compte
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function signOut() {
    await send('POST', '/api/auth/sign-out', {});
    router.replace('/connexion');
  }

  const avatar = (
    <span className="grid size-7 flex-none place-items-center rounded-[9px] bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-[13px] font-semibold text-accent">
      {initial(shopName)}
    </span>
  );

  const item =
    'flex h-9 w-full items-center gap-2.5 rounded-[9px] px-2.5 text-left text-[13px] hover:bg-soft';

  return (
    <div ref={ref} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={placement === 'top' ? `${fr.nav.account} · ${shopName}` : undefined}
        onClick={() => setOpen((o) => !o)}
        className={
          placement === 'side'
            ? 'flex w-full items-center gap-2.5 rounded-xl p-2 text-left hover:bg-[color-mix(in_srgb,var(--ink)_5%,transparent)]'
            : 'flex items-center rounded-xl p-1'
        }
      >
        {avatar}
        {placement === 'side' ? (
          <span className="min-w-0">
            <span className="block truncate">{shopName}</span>
            <small className="block text-xs text-muted">{fr.nav.account}</small>
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          onKeyDown={onMenuKey}
          className={`absolute z-40 min-w-[200px] rounded-[14px] bg-card p-1.5 shadow-pop ${
            placement === 'side' ? 'bottom-full left-0 mb-2' : 'top-full right-0 mt-2'
          }`}
        >
          <Link
            role="menuitem"
            tabIndex={-1}
            href="/reglages"
            className={item}
            onClick={() => setOpen(false)}
          >
            <Icon name="settings" />
            {fr.nav.settings}
          </Link>
          <button
            role="menuitem"
            tabIndex={-1}
            type="button"
            className={item}
            onClick={toggleTheme}
          >
            <Icon name="theme" />
            {fr.nav.theme}
          </button>
          <button role="menuitem" tabIndex={-1} type="button" className={item} onClick={signOut}>
            <Icon name="signOut" />
            {fr.nav.signOut}
          </button>
        </div>
      ) : null}
    </div>
  );
}

'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { fr } from '@/messages/fr';
import { AccountMenu } from './account-menu';
import { Brand } from './brand';
import { Icon, type IconName } from './icons';

/** Cinq entrées, pas plus (docs/01 §8) ; Réglages vit dans le menu du compte. */
const NAV: { href: string; label: string; icon: IconName }[] = [
  { href: '/', label: fr.nav.home, icon: 'home' },
  { href: '/lives', label: fr.nav.lives, icon: 'lives' },
  { href: '/articles', label: fr.nav.articles, icon: 'articles' },
  { href: '/argent', label: fr.nav.money, icon: 'money' },
  { href: '/importer', label: fr.nav.import, icon: 'import' },
];

const TITLES: Record<string, string> = {
  ...Object.fromEntries(NAV.map((n) => [n.href, n.label])),
  '/reglages': fr.nav.settings,
};

export function Shell({ shopName, children }: { shopName: string; children: ReactNode }) {
  const pathname = usePathname();
  const title = TITLES[pathname] ?? fr.appName;

  return (
    <div className="min-h-dvh desk:grid desk:grid-cols-[232px_minmax(0,1fr)]">
      <a
        href="#contenu"
        className="sr-only z-50 rounded-[10px] bg-card px-3 py-2 font-medium shadow-pop focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {fr.nav.skip}
      </a>
      <div className="hidden border-r border-line bg-side desk:block">
        <aside className="sticky top-0 flex h-dvh flex-col gap-[18px] px-3 py-[18px]">
          <div className="px-2 py-0.5">
            <Brand />
          </div>
          <nav aria-label={fr.nav.main} className="flex flex-col gap-0.5">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={pathname === item.href ? 'page' : undefined}
                className="flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-ink-2 hover:bg-[color-mix(in_srgb,var(--ink)_5%,transparent)] aria-[current=page]:bg-card aria-[current=page]:font-medium aria-[current=page]:text-ink aria-[current=page]:shadow-[var(--shadow-card),0_0_0_1px_var(--line)]"
              >
                <Icon name={item.icon} />
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="mt-auto">
            <AccountMenu shopName={shopName} placement="side" />
          </div>
        </aside>
      </div>

      <main
        id="contenu"
        tabIndex={-1}
        className="min-w-0 outline-none px-4 pt-3.5 pb-24 desk:px-7 desk:pt-[22px] desk:pb-[60px]"
      >
        <div className="mx-auto max-w-[1240px]">
          <header className="mb-3.5 flex items-center gap-3 desk:mb-[18px]">
            <h1 className="m-0 text-xl font-semibold tracking-[-0.02em] desk:text-[22px]">
              {title}
            </h1>
            <span className="flex-1" />
            <div className="desk:hidden">
              <AccountMenu shopName={shopName} placement="top" />
            </div>
          </header>
          {children}
        </div>
      </main>

      <nav
        aria-label={fr.nav.main}
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-[color-mix(in_srgb,var(--card)_92%,transparent)] px-1.5 pt-1.5 pb-[calc(6px+env(safe-area-inset-bottom))] backdrop-blur-[14px] desk:hidden"
      >
        {NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={pathname === item.href ? 'page' : undefined}
            className="flex flex-col items-center gap-[3px] rounded-[10px] py-1.5 text-[11px] text-muted aria-[current=page]:font-medium aria-[current=page]:text-ink"
          >
            <Icon name={item.icon} />
            {item.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { fr } from '@/messages/fr';
import './globals.css';

export const metadata: Metadata = {
  title: fr.appName,
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f8f8f6' },
    { media: '(prefers-color-scheme: dark)', color: '#0b0b0d' },
  ],
};

/** Thème forcé par la vendeuse (menu du compte), appliqué avant le premier rendu : pas d'éclair clair. */
const THEME_SCRIPT = `try{var t=localStorage.getItem('lm-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}

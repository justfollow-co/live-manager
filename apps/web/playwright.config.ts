import { defineConfig, devices } from '@playwright/test';

/**
 * Parcours de bout en bout, contre l'application réelle (base, comptes, Mailpit). Variables : celles du serveur
 * (.env), plus DATABASE_ADMIN_URL pour préparer les cas et MAILPIT_URL (par défaut http://127.0.0.1:8025).
 * L'application tourne en mode développement : en production, la configuration exige https et un vrai SMTP
 * (docs/08) ; la compilation est vérifiée à part. En local, un `pnpm dev` déjà lancé sur APP_URL est réutilisé.
 */
const appUrl = process.env.APP_URL ?? 'http://localhost:3000';
const port = new URL(appUrl).port || '3000';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: appUrl,
    trace: 'off',
    ...devices['iPhone 13 Mini'],
    browserName: 'chromium',
    viewport: { width: 375, height: 812 },
  },
  webServer: {
    command: `pnpm exec next dev -p ${port}`,
    url: `${appUrl}/connexion`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});

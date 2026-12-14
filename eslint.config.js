import { builtinModules } from 'node:module';
import js from '@eslint/js';
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const WEB = 'apps/web/**/*.{ts,tsx}';

// CLAUDE.md, règle 2 : le moteur ne dépend ni de React, ni de Next, ni d'une base de données, ni d'une API propre à Node.
const forbiddenInCore = {
  paths: builtinModules.map((name) => ({
    name,
    message: 'packages/core doit tourner dans un navigateur : pas de module Node.',
  })),
  patterns: [
    {
      group: ['node:*'],
      message: 'packages/core doit tourner dans un navigateur : pas de module Node.',
    },
    {
      group: ['react', 'react/*', 'react-dom', 'react-dom/*'],
      message: 'Pas de React dans le moteur.',
    },
    { group: ['next', 'next/*'], message: 'Pas de Next dans le moteur.' },
    {
      group: ['pg', 'pg/*', 'kysely', 'kysely/*', 'better-auth', 'better-auth/*'],
      message: 'Pas de base de données dans le moteur.',
    },
    { group: ['@live-manager/*'], message: 'Le moteur ne dépend d’aucun autre paquet du dépôt.' },
  ],
};

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/.next/**',
      '**/coverage/**',
      '**/dist/**',
      '**/next-env.d.ts',
      'design/**',
      'fixtures/**',
      'reference/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: { globals: { ...globals.es2022 } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  // Fichiers de configuration (Node) à la racine et dans les paquets
  {
    files: ['*.{js,mjs,ts}', '**/*.config.{js,mjs,ts}', 'apps/worker/build.mjs'],
    languageOptions: { globals: { ...globals.node } },
  },
  // Application Next.js : règles de Next, limitées à apps/web
  ...nextCoreWebVitals.map((config) => ({ ...config, files: [WEB] })),
  {
    files: [WEB],
    settings: { next: { rootDir: 'apps/web' } },
  },
  // Application : le code serveur (services, base, comptes, secrets) ne s'importe que depuis apps/web/server/,
  // qui porte la garde `server-only` (docs/04 §8). Les types seuls restent permis.
  {
    files: [WEB],
    // Les parcours de bout en bout (apps/web/e2e) préparent leurs cas en base : ils ne sont pas servis.
    ignores: ['apps/web/server/**', 'apps/web/e2e/**', 'apps/web/playwright.config.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@live-manager/services',
                '@live-manager/services/*',
                '@live-manager/db',
                '@live-manager/db/*',
                'pg',
                'kysely',
                'better-auth',
                'better-auth/*',
                'nodemailer',
              ],
              allowTypeImports: true,
              message: 'Code serveur : passer par apps/web/server/ (garde server-only).',
            },
          ],
        },
      ],
    },
  },
  // Moteur : aucune dépendance à l'environnement d'exécution
  {
    files: ['packages/core/src/**/*.ts'],
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      'no-restricted-imports': ['error', forbiddenInCore],
      'no-restricted-globals': [
        'error',
        ...['process', 'Buffer', 'require', 'module', '__dirname', '__filename', 'global'].map(
          (name) => ({ name, message: 'packages/core doit tourner dans un navigateur.' }),
        ),
      ],
    },
  },
  prettier,
);

import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Les paquets de l'espace de travail sont publiés en TypeScript source.
  transpilePackages: ['@live-manager/core', '@live-manager/services', '@live-manager/db'],
  // Image de production : un serveur autonome (server.js) avec ses seules dépendances (Dockerfile, docs/08).
  output: 'standalone',
  // Espace de travail pnpm : le traçage des dépendances part de la racine du dépôt.
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  poweredByHeader: false,
};

export default nextConfig;

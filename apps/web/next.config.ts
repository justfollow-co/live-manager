import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Les paquets de l'espace de travail sont publiés en TypeScript source.
  transpilePackages: ['@live-manager/core', '@live-manager/services'],
};

export default nextConfig;

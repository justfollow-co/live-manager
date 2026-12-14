// Compile le worker et le script de migration en deux fichiers JavaScript autonomes (dist/), pour l'image de
// production : ni tsx ni sources TypeScript sur le serveur. Les migrations SQL sont copiées à côté (migrations/),
// là où le script de migration les cherche (../migrations depuis dist/).
import { build } from 'esbuild';
import { cp, rm } from 'node:fs/promises';

await rm('dist', { recursive: true, force: true });
await build({
  entryPoints: { worker: 'src/main.ts', migrate: '../../packages/db/src/cli/migrate.ts' },
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  // pg charge son pilote natif facultatif par require : absent ici, il n'est pas embarqué.
  external: ['pg-native'],
  // Les dépendances CommonJS (pg) appellent require : on le fournit dans le module ESM.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  logLevel: 'warning',
});
await rm('migrations', { recursive: true, force: true });
await cp('../../packages/db/migrations', 'migrations', { recursive: true });
console.log('Worker et migrations compilés dans apps/worker/dist.');

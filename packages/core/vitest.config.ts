import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      // Le moteur seul : les scripts de développement (Node) n'en font pas partie.
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'text'],
      // Étape 2 (docs/05) : couverture du moteur ≥ 90 %. Les branches restantes sont surtout des gardes
      // `?? valeur` qu'impose `noUncheckedIndexedAccess` : seuil propre, plus bas.
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 80 },
    },
  },
});

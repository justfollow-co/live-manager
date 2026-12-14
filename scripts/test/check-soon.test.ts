import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { countMarkers, currentStep, LAST_STEP_WITH_SOON, soonVerdict } from '../soon/scan';

const roadmap = readFileSync(
  resolve(import.meta.dirname, '../../docs/05-feuille-de-route.md'),
  'utf8',
);
const chip = [{ file: 'apps/web/.next/static/chunks/a.js', count: 1 }];

describe('pastilles « bientôt » dans la compilation de production', () => {
  it('lit l’étape en cours dans docs/05', () => {
    expect(currentStep(roadmap)).toBeGreaterThanOrEqual(4);
    expect(() => currentStep('# Feuille de route\n')).toThrow(/Étape en cours/);
  });

  it('compte le marqueur du composant, pas le mot « bientôt » (« clé bientôt expirée » reste permis)', () => {
    expect(countMarkers('e("span",{className:"chip","data-soon":"",children:"bientôt"})')).toBe(1);
    expect(countMarkers('"Ta clé expire bientôt"')).toBe(0);
  });

  it('jusqu’à la fin de l’étape 5 : permises, et listées', () => {
    const verdict = soonVerdict(LAST_STEP_WITH_SOON, chip);
    expect(verdict.ok).toBe(true);
    expect(verdict.message).toContain('a.js');
  });

  it('étape 5 validée : une pastille restante fait échouer le contrôle', () => {
    const verdict = soonVerdict(LAST_STEP_WITH_SOON + 1, chip);
    expect(verdict.ok).toBe(false);
    expect(verdict.message).toContain('a.js');
    expect(soonVerdict(LAST_STEP_WITH_SOON + 1, []).ok).toBe(true);
  });
});

describe('la pastille passe toujours par le composant Soon', () => {
  const web = resolve(import.meta.dirname, '../../apps/web');
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory())
        return entry.name === 'node_modules' || entry.name.startsWith('.') ? [] : sources(path);
      return /\.tsx?$/.test(entry.name) ? [path] : [];
    });

  it('aucun autre fichier n’affiche le texte « bientôt » de la pastille', () => {
    const offenders = sources(web)
      .filter((path) => !path.endsWith('components/soon.tsx'))
      .filter((path) => readFileSync(path, 'utf8').includes('common.soon'))
      .map((path) => relative(web, path));
    expect(offenders).toEqual([]);
  });
});

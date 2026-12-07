import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from './helpers';

const SRC = join(ROOT, 'packages', 'core', 'src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

/**
 * CLAUDE.md, règle 9 : rien de propre à un canal hors de `packages/core/src/channels/<canal>/`.
 * Un canal ne peut être nommé que dans son dossier et dans le registre.
 */
const CHANNEL_WORDS: Record<string, string> = {
  tiktok: 'tiktok-shop',
  whatnot: 'whatnot',
};

describe('frontières du moteur', () => {
  it.each(Object.entries(CHANNEL_WORDS))(
    '« %s » n’apparaît que dans channels/%s/ et dans le registre',
    (word, folder) => {
      const allowed = join(SRC, 'channels', folder) + sep;
      const registry = join(SRC, 'channels', 'registry.ts');
      const offenders = files(SRC)
        .filter((f) => !f.startsWith(allowed) && f !== registry)
        .filter((f) => new RegExp(word, 'i').test(readFileSync(f, 'utf8')))
        .map((f) => relative(ROOT, f));
      expect(offenders).toEqual([]);
    },
  );
});

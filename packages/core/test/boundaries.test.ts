import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ROOT } from './helpers';

const SRC = join(ROOT, 'packages', 'core', 'src');
/** Ce fichier nomme les mots qu'il cherche. */
const THIS_FILE = fileURLToPath(import.meta.url);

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

/** CLAUDE.md, règle 13 : `packages/core` ne fait aucun appel réseau, ni dans son code ni dans ses tests. */
describe('aucun appel réseau dans le moteur', () => {
  const NETWORK =
    /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|from ['"]node:(http|https|net|tls|dgram)['"]/;

  it.each([
    ['src', SRC],
    ['test', join(ROOT, 'packages', 'core', 'test')],
    ['scripts', join(ROOT, 'packages', 'core', 'scripts')],
  ])('%s', (_, dir) => {
    const offenders = files(dir)
      .filter((f) => f.endsWith('.ts') && f !== THIS_FILE)
      .filter((f) => NETWORK.test(readFileSync(f, 'utf8')))
      .map((f) => relative(ROOT, f));
    expect(offenders).toEqual([]);
  });
});

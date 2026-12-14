/**
 * `pnpm check:soon` : après `pnpm build`, cherche les pastilles « bientôt » dans la compilation de production de
 * l'application (`apps/web/.next`) et échoue s'il en reste une fois l'étape 5 validée (étape en cours lue dans
 * docs/05). `--step N` remplace l'étape lue, pour vérifier le contrôle lui-même.
 */
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, resolve } from 'node:path';
import { countMarkers, currentStep, SCANNED_EXTENSIONS, soonVerdict } from './soon/scan';

const ROOT = resolve(import.meta.dirname, '..');
const BUILD = join(ROOT, 'apps/web/.next');

async function* files(dir: string): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'cache' && entry.name !== 'dev') yield* files(path);
    } else if (SCANNED_EXTENSIONS.includes(extname(entry.name))) {
      yield path;
    }
  }
}

if (!existsSync(join(BUILD, 'BUILD_ID'))) {
  console.error('Pas de compilation de production : lance `pnpm build` avant `pnpm check:soon`.');
  process.exit(1);
}

const flag = process.argv.indexOf('--step');
const step =
  flag >= 0
    ? Number(process.argv[flag + 1])
    : currentStep(await readFile(join(ROOT, 'docs/05-feuille-de-route.md'), 'utf8'));

const found: { file: string; count: number }[] = [];
for (const dir of ['server', 'static']) {
  if (!existsSync(join(BUILD, dir))) continue;
  for await (const path of files(join(BUILD, dir))) {
    const count = countMarkers(await readFile(path, 'utf8'));
    if (count > 0) found.push({ file: relative(ROOT, path), count });
  }
}

const verdict = soonVerdict(step, found);
(verdict.ok ? console.log : console.error)(verdict.message);
process.exit(verdict.ok ? 0 : 1);

/**
 * `pnpm whatnot:record` : enregistre un échantillon anonymisé de l'API Whatnot dans fixtures/whatnot/api/.
 *
 * La clé est lue dans WHATNOT_API_KEY et nulle part ailleurs ; elle n'est jamais affichée ni écrite. Pour ne pas
 * la laisser dans l'historique du terminal :
 *
 *   read -rs WHATNOT_API_KEY && export WHATNOT_API_KEY
 *   pnpm whatnot:record
 *   unset WHATNOT_API_KEY
 *
 * Options :
 *   --hide-show-titles    remplace les titres des lives par « Live 1 », « Live 2 »…
 *   --report-end AAAA-MM-JJ  fin de la semaine du rapport financier (par défaut : maintenant)
 *   --order-pages N       pages de 50 commandes (par défaut 2)
 *   --overwrite           remplace un enregistrement déjà présent
 *   --out DOSSIER         dossier de sortie (par défaut fixtures/whatnot/api)
 */
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { redact } from './whatnot/client';
import { DEFAULT_OPTIONS, record } from './whatnot/record';
import type { RecordOptions } from './whatnot/record';

const KEY_PREFIXES = ['wn_pat_tk_', 'wn_access_tk_'];

function parseArgs(argv: readonly string[], root: string, cwd: string): RecordOptions {
  const options: RecordOptions = {
    ...DEFAULT_OPTIONS,
    outDir: resolve(root, 'fixtures/whatnot/api'),
    reportEnd: new Date(),
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`Valeur manquante après ${arg ?? ''}.`);
      return v;
    };
    if (arg === '--hide-show-titles') options.hideShowTitles = true;
    else if (arg === '--overwrite') options.overwrite = true;
    else if (arg === '--out') options.outDir = resolve(cwd, value());
    else if (arg === '--order-pages') options.orderPages = Math.max(1, Number(value()) || 1);
    else if (arg === '--report-end') {
      const v = value();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v))
        throw new Error('--report-end attend une date AAAA-MM-JJ.');
      options.reportEnd = new Date(`${v}T23:59:59.999Z`);
    } else if (arg !== '--') throw new Error(`Option inconnue : ${arg ?? ''}.`);
  }
  return options;
}

async function main(): Promise<number> {
  const key = (process.env.WHATNOT_API_KEY ?? '').trim();
  // La clé ne reste pas dans l'environnement d'éventuels processus enfants.
  delete process.env.WHATNOT_API_KEY;
  if (!key) {
    console.error(
      'WHATNOT_API_KEY est vide. Lance : read -rs WHATNOT_API_KEY && export WHATNOT_API_KEY, puis pnpm whatnot:record.',
    );
    return 2;
  }
  if (!KEY_PREFIXES.some((p) => key.startsWith(p))) {
    console.log(
      'Attention : la clé ne commence ni par wn_pat_tk_ ni par wn_access_tk_. Je tente quand même.',
    );
  }
  try {
    // Racine du dépôt pour le dossier par défaut ; dossier de l'appel pour --out.
    const root = resolve(import.meta.dirname, '..');
    const options = parseArgs(process.argv.slice(2), root, process.env.INIT_CWD ?? process.cwd());
    const result = await record(key, options, {
      fetch,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      now: () => Date.now(),
      log: (m) => console.log(redact(m, key)),
      fs: {
        list: async (dir) => readdir(dir).catch(() => []),
        // Seulement les noms de RECORDING_FILE (record.ts) : fichiers et dossiers de l'enregistrement.
        remove: (path) => rm(path, { recursive: true, force: true }),
        mkdir: async (dir) => {
          await mkdir(dir, { recursive: true });
        },
        write: async (path, content) => {
          await mkdir(dirname(path), { recursive: true });
          await writeFile(path, content, 'utf8');
        },
      },
    });
    console.log(
      `\n${result.files.length} fichiers anonymisés dans ${options.outDir} (${result.requests} requêtes).`,
    );
    console.log(
      'Relis-les avant de les committer ; manifest.json liste chaque requête, findings.json résume ce qu’elles montrent.',
    );
    return 0;
  } catch (e) {
    console.error(redact(e instanceof Error ? e.message : String(e), key));
    return 1;
  }
}

main().then((code) => process.exit(code));

/**
 * Contrôle des pastilles « bientôt » (docs/08, liste de contrôle) : une fonction affichée mais pas encore active
 * est tolérée jusqu'à la fin de l'étape 5, plus après. Fonctions pures ; la lecture des fichiers est dans
 * `check-soon.ts`.
 */

/** Marqueur posé par le composant `Soon` de l'application, et lui seul. */
export const SOON_MARKER = 'data-soon';

/** Dernière étape où une pastille « bientôt » est permise. */
export const LAST_STEP_WITH_SOON = 5;

/** Fichiers de la compilation où le marqueur peut se trouver (code et pages rendues). */
export const SCANNED_EXTENSIONS = ['.js', '.mjs', '.cjs', '.html', '.rsc', '.body', '.json'];

const STEP_LINE = /^\*\*Étape en cours : (\d+)\*\*/m;

/** L'étape en cours, lue dans docs/05 (« **Étape en cours : N** »). Absente : erreur, le contrôle ne se saute pas. */
export function currentStep(roadmap: string): number {
  const match = STEP_LINE.exec(roadmap);
  if (!match?.[1]) {
    throw new Error('docs/05 : la ligne « **Étape en cours : N** » est introuvable.');
  }
  return Number(match[1]);
}

/** Nombre de marqueurs dans un fichier. */
export function countMarkers(content: string): number {
  return content.split(SOON_MARKER).length - 1;
}

export type SoonVerdict = { ok: boolean; message: string };

/** Verdict : des marqueurs après l'étape 5 font échouer le contrôle. */
export function soonVerdict(step: number, found: { file: string; count: number }[]): SoonVerdict {
  const files = found.filter((f) => f.count > 0);
  if (files.length === 0) {
    return { ok: true, message: 'Aucune pastille « bientôt » dans la compilation.' };
  }
  const list = files.map((f) => `  - ${f.file}`).join('\n');
  if (step > LAST_STEP_WITH_SOON) {
    return {
      ok: false,
      message: `Étape ${step} : il reste des pastilles « bientôt » dans la compilation de production, alors qu'elles ne sont permises que jusqu'à l'étape ${LAST_STEP_WITH_SOON}.\n${list}`,
    };
  }
  return {
    ok: true,
    message: `Étape ${step} : pastilles « bientôt » permises jusqu'à la fin de l'étape ${LAST_STEP_WITH_SOON}, trouvées dans :\n${list}`,
  };
}

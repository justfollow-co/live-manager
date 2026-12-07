/**
 * Nettoyage d'une valeur brute de fichier : les exports terminent souvent leurs valeurs par une tabulation
 * et contiennent des espaces insécables (docs/02 §1.1). Toujours nettoyer avant d'interpréter.
 */
export function cleanCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/\t/g, '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .trim();
}

/** Valeur nettoyée, ou `null` si vide ou marquée absente (`/`). */
export function optionalText(value: unknown): string | null {
  const s = cleanCell(value);
  return s === '' || s === '/' ? null : s;
}

/**
 * Mise en forme pour l'affichage (docs/07 §5) et lecture des saisies. Aucun calcul métier ici.
 */

/** « 14 déc. 2026 », dans le fuseau de la boutique. */
export function formatDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone,
  }).format(new Date(iso));
}

/** Points de base → « 12,5 » (pourcentage à une décimale au plus, sans zéro inutile). */
export function bpToPercentInput(bp: number | null): string {
  if (bp === null) return '';
  const whole = Math.trunc(bp / 100);
  const rest = bp % 100;
  if (rest === 0) return String(whole);
  return `${whole},${String(rest).padStart(2, '0').replace(/0$/, '')}`;
}

/**
 * Saisie d'un pourcentage (« 12,5 », « 12.5 », « 20 ») → points de base entiers, sans passer par un flottant.
 * `null` pour un champ vide ; `undefined` pour une saisie illisible ou hors de 0–100.
 */
export function percentInputToBp(input: string): number | null | undefined {
  const text = input.trim().replace(/\s|%/g, '');
  if (text === '') return null;
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text);
  if (!match) return undefined;
  const bp = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return bp <= 10000 ? bp : undefined;
}

/** Initiale du nom de la boutique (pastille du compte). */
export function initial(name: string): string {
  return name.trim().charAt(0).toLocaleUpperCase('fr-FR') || '·';
}

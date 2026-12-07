/**
 * Arrondis au centime (docs/03, « Arrondis ») : demi supérieur, en s'éloignant de zéro pour un négatif
 * (comme `ROUND_HALF_UP` de l'oracle). Calcul exact en entiers longs : aucune fraction de centime ne passe
 * par un flottant.
 */

/** `a × b / c`, arrondi à l'entier, demi supérieur. `c` non nul. */
export function mulDivRound(a: number, b: number, c: number): number {
  if (c === 0) throw new RangeError('division par zéro');
  const n = BigInt(a) * BigInt(b);
  const d = BigInt(c);
  const negative = n < 0n !== d < 0n;
  const absN = n < 0n ? -n : n;
  const absD = d < 0n ? -d : d;
  const q = (2n * absN + absD) / (2n * absD);
  return Number(negative ? -q : q);
}

/** `a / c`, arrondi à l'entier, demi supérieur. */
export function divRound(a: number, c: number): number {
  return mulDivRound(a, 1, c);
}

/** Taux exprimé en points de base (1 % = 100) : `montant × taux`, arrondi au centime. */
export function applyBps(cents: number, bps: number): number {
  return mulDivRound(cents, bps, 10_000);
}

/** Moyenne exacte (non arrondie) d'un total en centimes sur une quantité ; `null` si la quantité est nulle. */
export function perUnit(totalCents: number, qty: number): number | null {
  return qty === 0 ? null : totalCents / qty;
}

/** Arrondi d'affichage d'un montant moyen (centimes non entiers) au centime, demi supérieur. */
export function roundCents(value: number): number {
  const r = Math.round(Math.abs(value) + 1e-9);
  return value < 0 ? -r : r;
}

/** Rapport `a / b` ; `null` si `b` est nul (jamais de division par zéro affichée comme 0). */
export function ratio(a: number, b: number): number | null {
  return b === 0 ? null : a / b;
}

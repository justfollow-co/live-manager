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

/**
 * Répartit un total en centimes au prorata de poids entiers positifs ou nuls, sans perdre un centime :
 * parts arrondies vers le bas, puis les centimes restants aux plus grands restes (à égalité, dans l'ordre).
 * Tous les poids nuls : parts égales. La somme des parts égale toujours le total.
 */
export function allocateCents(total: number, weights: readonly number[]): number[] {
  if (weights.length === 0) return [];
  const sum = weights.reduce((s, w) => s + w, 0);
  const w = sum === 0 ? weights.map(() => 1) : weights;
  const den = BigInt(sum === 0 ? weights.length : sum);
  const sign = total < 0 ? -1n : 1n;
  const abs = BigInt(Math.abs(total));
  const parts = w.map((x) => (abs * BigInt(x)) / den);
  const rests = w.map((x, i) => ({ i, rest: (abs * BigInt(x)) % den }));
  let left = abs - parts.reduce((s, p) => s + p, 0n);
  rests.sort((a, b) => (a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1));
  for (const { i } of rests) {
    if (left === 0n) break;
    parts[i] = (parts[i] ?? 0n) + 1n;
    left -= 1n;
  }
  return parts.map((p) => Number(sign * p));
}

/** Valeur attendue (première ligne d'un résultat, groupe d'une expression) : erreur claire plutôt qu'un `!`. */
export function required<T>(value: T | null | undefined, what = 'valeur'): T {
  if (value === null || value === undefined) throw new Error(`Base de données : ${what} absente.`);
  return value;
}

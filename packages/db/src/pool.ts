/**
 * Pool de connexions avec la lecture des types adaptée aux règles du dépôt :
 * - bigint (montants en centimes) lu en nombre entier, avec erreur au-delà de Number.MAX_SAFE_INTEGER plutôt
 *   qu'une valeur fausse (CLAUDE.md, règle 3 : jamais d'arrondi silencieux) ;
 * - date lue en chaîne « AAAA-MM-JJ », sans passage par un fuseau.
 * Les réglages sont propres au pool : rien n'est changé globalement dans `pg`.
 */
import pg from 'pg';

const INT8 = 20;
const DATE = 1082;

export function parseSafeInteger(text: string): number {
  const value = Number(text);
  if (!Number.isSafeInteger(value))
    throw new Error(`Entier hors limites lu dans la base : ${text}`);
  return value;
}

const types = {
  getTypeParser(oid: number, format?: 'text' | 'binary') {
    if (oid === INT8) return parseSafeInteger;
    if (oid === DATE) return (text: string) => text;
    return pg.types.getTypeParser(oid, format);
  },
} as pg.CustomTypesConfig;

export function createPool(
  connectionString: string,
  options: Omit<pg.PoolConfig, 'connectionString' | 'types'> = {},
) {
  return new pg.Pool({ connectionString, types, ...options });
}

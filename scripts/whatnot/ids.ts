/** Identifiants Whatnot : reconnaître leur forme sans jamais exposer leur valeur. */

const BASE64 = /^[A-Za-z0-9+/]+=*$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Identifiant base64 de la forme `Type:12345`, s'il en est un. */
export function decodedId(id: string): { type: string; number: string } | null {
  if (!BASE64.test(id) || id.length < 8) return null;
  const text = Buffer.from(id, 'base64').toString('utf8');
  const m = /^([A-Za-z]+):(\d+)$/.exec(text);
  return m?.[1] && m[2] ? { type: m[1], number: m[2] } : null;
}

export function encodeId(type: string, number: string): string {
  return Buffer.from(`${type}:${number}`, 'utf8').toString('base64');
}

/** Forme d'un identifiant, sans sa valeur : longueur, alphabet, et contenu décodé s'il est en base64. */
export function idShape(id: string): string {
  let charset = 'autre';
  if (/^\d+$/.test(id)) charset = 'chiffres';
  else if (UUID.test(id)) charset = 'uuid';
  else if (/^[0-9a-f]+$/i.test(id)) charset = 'hexadécimal';
  else if (BASE64.test(id)) charset = 'base64 ?';
  const decoded = decodedId(id);
  const suffix = decoded
    ? `, base64 de « ${decoded.type}:<${decoded.number.length} chiffres> »`
    : '';
  return `${id.length} caractères, ${charset}${suffix}`;
}

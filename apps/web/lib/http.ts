/**
 * Appels du navigateur vers l'application : /api/auth (comptes) et /api/v1 (services). Même origine : le
 * navigateur envoie le cookie de session et l'en-tête Origin, exigé par toute route qui modifie.
 */
export type Reply = { ok: boolean; status: number; code: string | null; data: unknown };

export async function send(method: string, path: string, body?: unknown): Promise<Reply> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { ok: false, status: 0, code: 'network', data: null };
  }
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { ok: response.ok, status: response.status, code: errorCode(data), data };
}

/** Code d'erreur de Better Auth (`{ code }`) ou de /api/v1 (`{ error: { code } }`). */
function errorCode(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  if ('code' in data && typeof data.code === 'string') return data.code;
  if ('error' in data && typeof data.error === 'object' && data.error !== null) {
    const inner = data.error;
    if ('code' in inner && typeof inner.code === 'string') return inner.code;
  }
  return null;
}

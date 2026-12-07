/** Empreinte SHA-256 (hexadécimal) d'un fichier, par WebCrypto : identique dans le navigateur et sur le serveur. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes); // ArrayBuffer dédié, accepté par subtle.digest
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

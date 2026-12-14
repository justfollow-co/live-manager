/**
 * Chiffrement des secrets confiés par les vendeurs (docs/04 §8) : AES-256-GCM côté application.
 * - Clés dans ENCRYPTION_KEYS : « identifiant:clé de 32 octets en base64 », séparées par des virgules. La
 *   première chiffre, toutes déchiffrent ; changer de clé = ajouter la nouvelle en tête, rechiffrer, retirer
 *   l'ancienne. Jamais en base, jamais dans une sauvegarde.
 * - Format stocké : nonce (12 octets, aléatoire à chaque chiffrement) ‖ texte chiffré ‖ étiquette (16 octets),
 *   avec l'identifiant de la clé à côté.
 * - Données associées : l'objet et l'identifiant de la ligne (« channel_connection:<id> »). Un chiffré recopié
 *   sur une autre ligne, ou d'une boutique à une autre, ne se déchiffre pas.
 * Aucun message d'erreur ne contient une clé ni un secret.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const KEY_ID = /^[a-z0-9_-]{1,16}$/;

export type Sealed = { ciphertext: Buffer; keyId: string };

export type SecretPurpose = 'channel_connection' | 'workspace_secret';

export class CryptoConfigError extends Error {
  constructor(reason: string) {
    super(`ENCRYPTION_KEYS invalide : ${reason}`);
    this.name = 'CryptoConfigError';
  }
}

export class DecryptError extends Error {
  constructor() {
    super('Secret illisible : clé inconnue, chiffré altéré ou recopié ailleurs.');
    this.name = 'DecryptError';
  }
}

/** Lit ENCRYPTION_KEYS. Les messages d'erreur nomment la position, jamais la valeur. */
export function parseEncryptionKeys(value: string): Map<string, Buffer> {
  const keys = new Map<string, Buffer>();
  const entries = value.split(',').map((e) => e.trim());
  entries.forEach((entry, index) => {
    const position = `entrée ${index + 1}`;
    const colon = entry.indexOf(':');
    if (colon < 0) throw new CryptoConfigError(`${position} sans « identifiant: »`);
    const id = entry.slice(0, colon);
    const key = Buffer.from(entry.slice(colon + 1), 'base64');
    if (!KEY_ID.test(id))
      throw new CryptoConfigError(`${position} : identifiant attendu en [a-z0-9_-]`);
    if (key.length !== KEY_BYTES)
      throw new CryptoConfigError(`${position} : clé de 32 octets attendue`);
    if (keys.has(id)) throw new CryptoConfigError(`${position} : identifiant en double`);
    keys.set(id, key);
  });
  if (keys.size === 0) throw new CryptoConfigError('aucune clé');
  return keys;
}

export type SecretBox = {
  /** identifiant de la clé qui chiffre */
  currentKeyId: string;
  seal: (plaintext: Buffer | string, purpose: SecretPurpose, rowId: string) => Sealed;
  open: (sealed: Sealed, purpose: SecretPurpose, rowId: string) => Buffer;
};

export function createSecretBox(encryptionKeys: string): SecretBox {
  const keys = parseEncryptionKeys(encryptionKeys);
  const [currentKeyId, currentKey] = [...keys.entries()][0] ?? [];
  if (!currentKeyId || !currentKey) throw new CryptoConfigError('aucune clé');
  const aad = (purpose: SecretPurpose, rowId: string) => Buffer.from(`lm:v1:${purpose}:${rowId}`);
  return {
    currentKeyId,
    seal(plaintext, purpose, rowId) {
      const nonce = randomBytes(NONCE_BYTES);
      const cipher = createCipheriv('aes-256-gcm', currentKey, nonce, { authTagLength: TAG_BYTES });
      cipher.setAAD(aad(purpose, rowId));
      const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
      return { ciphertext: Buffer.concat([nonce, body, cipher.getAuthTag()]), keyId: currentKeyId };
    },
    open({ ciphertext, keyId }, purpose, rowId) {
      const key = keys.get(keyId);
      if (!key || ciphertext.length < NONCE_BYTES + TAG_BYTES) throw new DecryptError();
      const nonce = ciphertext.subarray(0, NONCE_BYTES);
      const tag = ciphertext.subarray(ciphertext.length - TAG_BYTES);
      const body = ciphertext.subarray(NONCE_BYTES, ciphertext.length - TAG_BYTES);
      try {
        const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES });
        decipher.setAAD(aad(purpose, rowId));
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(body), decipher.final()]);
      } catch {
        throw new DecryptError();
      }
    },
  };
}

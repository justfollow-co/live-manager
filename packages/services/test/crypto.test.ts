import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CryptoConfigError,
  DecryptError,
  createSecretBox,
  parseEncryptionKeys,
} from '../src/crypto';

const key = () => randomBytes(32).toString('base64');

describe('chiffrement des secrets (AES-256-GCM)', () => {
  const k1 = key();
  const k2 = key();
  const box = createSecretBox(`k1:${k1}`);
  const row = randomUUID();

  it('chiffre et déchiffre ; nonce aléatoire ; jamais le secret en clair dans le chiffré', () => {
    const secret = 'wn_pat_tk_exemple_secret_123';
    const a = box.seal(secret, 'channel_connection', row);
    const b = box.seal(secret, 'channel_connection', row);
    expect(a.keyId).toBe('k1');
    expect(a.ciphertext.equals(b.ciphertext)).toBe(false);
    expect(a.ciphertext.length).toBe(12 + Buffer.byteLength(secret) + 16);
    expect(a.ciphertext.toString('latin1')).not.toContain('wn_pat_tk_');
    expect(box.open(a, 'channel_connection', row).toString()).toBe(secret);
  });

  it('un chiffré recopié sur une autre ligne ou un autre usage ne se déchiffre pas', () => {
    const sealed = box.seal('secret', 'channel_connection', row);
    expect(() => box.open(sealed, 'channel_connection', randomUUID())).toThrow(DecryptError);
    expect(() => box.open(sealed, 'workspace_secret', row)).toThrow(DecryptError);
  });

  it('un chiffré altéré ou une clé inconnue est refusé', () => {
    const sealed = box.seal('secret', 'channel_connection', row);
    const tampered = Buffer.from(sealed.ciphertext);
    tampered[13] = (tampered[13] ?? 0) ^ 1;
    expect(() => box.open({ ...sealed, ciphertext: tampered }, 'channel_connection', row)).toThrow(
      DecryptError,
    );
    expect(() => box.open({ ...sealed, keyId: 'k9' }, 'channel_connection', row)).toThrow(
      DecryptError,
    );
    expect(() =>
      box.open({ ...sealed, ciphertext: Buffer.alloc(5) }, 'channel_connection', row),
    ).toThrow(DecryptError);
  });

  it('rotation : la nouvelle clé en tête chiffre, l’ancienne déchiffre encore', () => {
    const old = box.seal('secret', 'workspace_secret', row);
    const rotated = createSecretBox(`k2:${k2},k1:${k1}`);
    expect(rotated.currentKeyId).toBe('k2');
    expect(rotated.open(old, 'workspace_secret', row).toString()).toBe('secret');
    expect(rotated.seal('secret', 'workspace_secret', row).keyId).toBe('k2');
    // Une fois l'ancienne retirée, ses chiffrés ne s'ouvrent plus.
    expect(() => createSecretBox(`k2:${k2}`).open(old, 'workspace_secret', row)).toThrow(
      DecryptError,
    );
  });

  it('configuration invalide : message sans la valeur de la clé', () => {
    const short = Buffer.alloc(16, 7).toString('base64');
    for (const value of ['', 'sans-deux-points', `K1:${k1}`, `k1:${short}`, `k1:${k1},k1:${k2}`]) {
      let message = '';
      try {
        parseEncryptionKeys(value);
      } catch (error) {
        expect(error).toBeInstanceOf(CryptoConfigError);
        message = (error as Error).message;
      }
      expect(message, value).toMatch(/^ENCRYPTION_KEYS invalide/);
      expect(message).not.toContain(k1);
      expect(message).not.toContain(short);
    }
  });
});

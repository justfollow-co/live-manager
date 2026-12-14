import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { EnvError, loadServerEnv } from '../src/env';

const DEV = {
  APP_URL: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  DATABASE_APP_URL: 'postgres://lm_app:secret-app-123@db:5432/live_manager',
  DATABASE_AUTH_URL: 'postgres://lm_auth:secret-auth-123@db:5432/live_manager',
  SMTP_HOST: 'mailpit',
  SMTP_PORT: '1025',
  SMTP_FROM: 'Live Manager <test@exemple.test>',
  ENCRYPTION_KEYS: `k1:${randomBytes(32).toString('base64')}`,
};
const PROD = {
  ...DEV,
  NODE_ENV: 'production',
  APP_URL: 'https://app.exemple.test',
  SMTP_USER: 'envoi',
  SMTP_PASSWORD: 'mot-de-passe-smtp',
  ALERT_EMAIL: 'alertes@exemple.test',
};

describe('variables d’environnement', () => {
  it('se lisent et se typent', () => {
    const env = loadServerEnv(DEV);
    expect(env.SMTP_PORT).toBe(1025);
    expect(env.SMTP_SECURE).toBe(false);
    expect(env.NODE_ENV).toBe('development');
    expect(env.ALERT_EMAIL).toBeUndefined(); // facultative hors production
  });

  it('une variable vide vaut une variable absente', () => {
    expect(loadServerEnv({ ...DEV, ALERT_EMAIL: '', SMTP_USER: '' }).ALERT_EMAIL).toBeUndefined();
    expect(() => loadServerEnv({ ...PROD, ALERT_EMAIL: '' })).toThrow(/ALERT_EMAIL \(obligatoire/);
  });

  it('le démarrage est refusé sans clé de chiffrement', () => {
    expect(() => loadServerEnv({ ...DEV, ENCRYPTION_KEYS: undefined })).toThrow(/ENCRYPTION_KEYS/);
  });

  it('en production, le démarrage est refusé sans ALERT_EMAIL', () => {
    expect(loadServerEnv(PROD).ALERT_EMAIL).toBe('alertes@exemple.test');
    const withoutAlert = Object.fromEntries(
      Object.entries(PROD).filter(([name]) => name !== 'ALERT_EMAIL'),
    );
    expect(() => loadServerEnv(withoutAlert)).toThrow(EnvError);
    expect(() => loadServerEnv(withoutAlert)).toThrow(/ALERT_EMAIL \(obligatoire en production\)/);
  });

  it('en production : HTTPS et identifiants SMTP obligatoires', () => {
    expect(() => loadServerEnv({ ...PROD, APP_URL: 'http://app.exemple.test' })).toThrow(/APP_URL/);
    expect(() => loadServerEnv({ ...PROD, SMTP_PASSWORD: undefined })).toThrow(/SMTP_USER/);
  });

  it('le message nomme les variables, jamais leurs valeurs', () => {
    const broken = {
      ...DEV,
      BETTER_AUTH_SECRET: 'trop-court',
      DATABASE_APP_URL: 'pas une url secret-app-123',
      ENCRYPTION_KEYS: 'k1:c2VjcmV0LWNvdXJ0',
    };
    try {
      loadServerEnv(broken);
      expect.unreachable();
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('BETTER_AUTH_SECRET');
      expect(message).toContain('DATABASE_APP_URL');
      expect(message).toContain('ENCRYPTION_KEYS (entrée 1 : clé de 32 octets attendue)');
      expect(message).not.toContain('c2VjcmV0LWNvdXJ0');
      expect(message).not.toContain('trop-court');
      expect(message).not.toContain('secret-app-123');
    }
  });
});

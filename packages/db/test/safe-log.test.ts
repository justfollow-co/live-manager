/**
 * Le journal n'écrit jamais un mot de passe ni une adresse de connexion, même quand le pilote Postgres échoue
 * (son objet d'erreur transporte la connexion entière). Vaut pour l'application, le worker et les scripts.
 */
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';
import { describe, expect, inject, it } from 'vitest';
import { required } from '../src/required';
import { createLogger, describeError, redact } from '../src/safe-log';
import { describeDb } from './db';

const PASSWORD = 'Mauvais-Secret-4242';

function capture() {
  const lines: string[] = [];
  return { lines, logger: createLogger((line) => lines.push(line)) };
}

describe('nettoyage', () => {
  it('masque adresses de connexion, secrets de l’environnement, clés Whatnot et e-mails', () => {
    const env = {
      DATABASE_APP_URL: `postgres://lm_app:${PASSWORD}@db:5432/live_manager`,
      SMTP_PASSWORD: 'smtp-pass-99',
    };
    const text = [
      `échec postgres://lm_app:${PASSWORD}@db:5432/live_manager`,
      `mot de passe seul ${PASSWORD}`,
      'smtp smtp-pass-99',
      'clé wn_pat_tk_abcDEF123 et wn_access_tk_x',
      'adresse vendeuse@exemple.fr',
      'https://user:pw@hote.test/chemin',
    ].join(' | ');
    const out = redact(text, env);
    for (const leak of [
      PASSWORD,
      'smtp-pass-99',
      'wn_pat_tk_',
      'wn_access_tk_',
      'vendeuse@',
      'postgres://',
      'user:pw',
    ]) {
      expect(out).not.toContain(leak);
    }
    expect(out).toContain('échec');
  });

  it("n'écrit que le code et le message, jamais les propriétés de l'erreur", () => {
    const error = Object.assign(new Error('connexion perdue'), {
      code: '57P01',
      client: { password: PASSWORD, connectionString: `postgres://x:${PASSWORD}@h/db` },
    });
    expect(describeError(error)).toEqual({ code: '57P01', message: 'connexion perdue' });
    const { lines, logger } = capture();
    logger.error('worker.job', error);
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain(PASSWORD);
    expect(JSON.parse(required(lines[0]))).toMatchObject({
      level: 'error',
      context: 'worker.job',
      code: '57P01',
    });
  });
});

describeDb('erreurs réelles du pilote Postgres', () => {
  const badUrl = () => {
    const u = new URL(required(inject('adminUrl')));
    u.password = PASSWORD;
    return u.toString();
  };

  it('une connexion refusée est journalisée sans mot de passe ni adresse', async () => {
    const client = new pg.Client({ connectionString: badUrl() });
    const error = await client.connect().then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).not.toBeNull();
    const { lines, logger } = capture();
    logger.error('app.request', error);
    const out = lines.join('\n');
    expect(out).toContain('28P01'); // mot de passe refusé : le code reste lisible
    expect(out).not.toContain(PASSWORD);
    expect(out).not.toContain(badUrl());
    expect(out).not.toMatch(/postgres(ql)?:\/\//);
  });

  it('le script de migration échoue sans écrire le mot de passe ni l’adresse', async () => {
    const cli = fileURLToPath(new URL('../src/cli/migrate.ts', import.meta.url));
    const tsx = fileURLToPath(new URL('../node_modules/.bin/tsx', import.meta.url));
    const result = await promisify(execFile)(tsx, [cli], {
      env: { PATH: process.env.PATH, DATABASE_OWNER_URL: badUrl() },
    }).then(
      () => ({ code: 0, out: '' }),
      (e: { code: number; stdout: string; stderr: string }) => ({
        code: e.code,
        out: e.stdout + e.stderr,
      }),
    );
    expect(result.code).toBe(1);
    expect(result.out).toContain('28P01');
    expect(result.out).not.toContain(PASSWORD);
    expect(result.out).not.toMatch(/postgres(ql)?:\/\//);
  });
});

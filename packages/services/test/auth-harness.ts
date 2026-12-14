/**
 * Better Auth sur une base de test neuve, en lm_auth, interrogé par de vraies requêtes HTTP (les limites par IP
 * ne s'appliquent qu'aux requêtes, pas aux appels directs). Les e-mails sont capturés au lieu d'être envoyés.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, inject } from 'vitest';
import { createLogger, createPool, required } from '@live-manager/db';
import { useTestDb, type TestDb } from '@live-manager/db/testing';
import { withDatabase } from '@live-manager/db/testing/global-setup';
import { createAuthHandler } from '../src/auth/account';
import { createAuth, type Auth } from '../src/auth/auth';
import type { Email } from '../src/mailer';

export const APP_URL = 'http://localhost:3000';
export const SECRET = randomBytes(32).toString('hex');

export type Reply = { status: number; body: unknown; cookie: string | null };

export type AuthHarness = {
  db: TestDb;
  pool: Pool;
  auth: Auth;
  emails: Email[];
  logs: string[];
  /** POST /api/auth{path}, depuis l'IP donnée, avec le cookie de session éventuel */
  post: (
    path: string,
    body: object,
    options?: { ip?: string; cookie?: string | null },
  ) => Promise<Reply>;
  get: (path: string, options?: { ip?: string; cookie?: string | null }) => Promise<Reply>;
  /** attend que les e-mails envoyés « plus tard » soient partis */
  flush: () => Promise<void>;
  /** dernier code reçu par cette adresse */
  lastCode: (email: string) => string;
};

export const newEmail = () => `${randomUUID()}@exemple.test`;
let ipCounter = 0;
export const newIp = () => `203.0.113.${(ipCounter = (ipCounter % 250) + 1)}`;

export function useAuth(): () => AuthHarness {
  const getDb = useTestDb();
  let harness: AuthHarness | undefined;
  let pool: Pool | undefined;
  beforeAll(async () => {
    const db = getDb();
    pool = createPool(withDatabase(required(inject('adminUrl')), db.name), { max: 4 });
    // Comme une vraie connexion lm_auth (rôle et schéma par défaut).
    pool.on('connect', (c) => void c.query('set role lm_auth; set search_path to auth'));
    const emails: Email[] = [];
    const logs: string[] = [];
    const auth = createAuth({
      env: { APP_URL, BETTER_AUTH_SECRET: SECRET, NODE_ENV: 'test' },
      pool,
      mailer: { send: async (email) => void emails.push(email) },
      logger: createLogger((line) => logs.push(line)),
    });
    const handler = createAuthHandler(auth);
    const request = async (
      method: string,
      path: string,
      body: object | null,
      ip: string,
      cookie?: string | null,
    ) => {
      const headers = new Headers({ origin: APP_URL, 'x-forwarded-for': ip });
      if (body) headers.set('content-type', 'application/json');
      if (cookie) headers.set('cookie', cookie);
      const response = await handler(
        new Request(`${APP_URL}/api/auth${path}`, {
          method,
          headers,
          body: body ? JSON.stringify(body) : null,
        }),
      );
      const text = await response.text();
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        // corps non JSON (404)
      }
      const setCookie = response.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
      return { status: response.status, body: parsed, cookie: setCookie || null };
    };
    harness = {
      db,
      pool,
      auth,
      emails,
      logs,
      post: (path, body, o = {}) => request('POST', path, body, o.ip ?? newIp(), o.cookie),
      get: (path, o = {}) => request('GET', path, null, o.ip ?? newIp(), o.cookie),
      flush: () => new Promise((resolve) => setTimeout(resolve, 20)),
      lastCode: (email) => {
        const mail = [...emails].reverse().find((e) => e.to === email);
        const code = /Ton code : (\d{6})/.exec(mail?.text ?? '')?.[1];
        if (!code) throw new Error(`Aucun code reçu par ${email}`);
        return code;
      },
    };
  });
  // Enregistré après useTestDb : exécuté avant la suppression de la base.
  afterAll(async () => {
    await pool?.end();
  });
  return () => required(harness, 'harnais');
}

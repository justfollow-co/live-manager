/**
 * Les services sur une base de test neuve, avec les vrais rôles : Better Auth en lm_auth, les services en lm_app
 * (RLS). Interrogés par de vraies requêtes HTTP (les limites par IP ne s'appliquent qu'aux requêtes, pas aux
 * appels directs). Les e-mails sont capturés au lieu d'être envoyés.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, inject } from 'vitest';
import { createLogger, createPool, required } from '@live-manager/db';
import { useTestDb, type TestDb } from '@live-manager/db/testing';
import { withDatabase } from '@live-manager/db/testing/global-setup';
import { handleApiV1 } from '../src/api/v1';
import { createAuthHandler } from '../src/auth/account';
import type { Auth } from '../src/auth/auth';
import { assembleDeps, type Deps } from '../src/context';
import type { Email } from '../src/mailer';

export const APP_URL = 'http://localhost:3000';
export const SECRET = randomBytes(32).toString('hex');
export const ENCRYPTION_KEYS = `k1:${randomBytes(32).toString('base64')}`;

export type Reply = { status: number; body: unknown; cookie: string | null };
type Options = { ip?: string; cookie?: string | null; origin?: string | null; referer?: string };

export type AuthHarness = {
  db: TestDb;
  /** connexions lm_auth */
  pool: Pool;
  auth: Auth;
  deps: Deps;
  emails: Email[];
  logs: string[];
  /** POST /api/auth{path}, depuis l'IP donnée, avec le cookie de session éventuel */
  post: (path: string, body: object, options?: Options) => Promise<Reply>;
  get: (path: string, options?: Options) => Promise<Reply>;
  /** /api/v1{path} */
  api: (method: string, path: string, body?: unknown, options?: Options) => Promise<Reply>;
  /** attend que les e-mails envoyés « plus tard » soient partis */
  flush: () => Promise<void>;
  /** dernier code reçu par cette adresse */
  lastCode: (email: string) => string;
};

export const newEmail = () => `${randomUUID()}@exemple.test`;
let ipCounter = 0;
export const newIp = () => `203.0.113.${(ipCounter = (ipCounter % 250) + 1)}`;

async function toReply(response: Response): Promise<Reply> {
  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // corps non JSON (404 de Better Auth)
  }
  const setCookie = response.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  return { status: response.status, body: parsed, cookie: setCookie || null };
}

function buildRequest(url: string, method: string, body: unknown, o: Options): Request {
  const headers = new Headers({ 'x-forwarded-for': o.ip ?? newIp() });
  if (o.origin !== null) headers.set('origin', o.origin ?? APP_URL);
  if (o.referer) headers.set('referer', o.referer);
  if (body !== undefined) headers.set('content-type', 'application/json');
  if (o.cookie) headers.set('cookie', o.cookie);
  return new Request(url, {
    method,
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  });
}

export function useAuth(): () => AuthHarness {
  const getDb = useTestDb();
  let harness: AuthHarness | undefined;
  const pools: Pool[] = [];
  beforeAll(async () => {
    const db = getDb();
    const url = withDatabase(required(inject('adminUrl')), db.name);
    // Comme de vraies connexions lm_auth et lm_app (rôle et schéma par défaut).
    const authPool = createPool(url, { max: 4 });
    authPool.on('connect', (c) => void c.query('set role lm_auth; set search_path to auth'));
    const appPool = createPool(url, { max: 4 });
    appPool.on('connect', (c) => void c.query('set role lm_app'));
    pools.push(authPool, appPool);
    const emails: Email[] = [];
    const logs: string[] = [];
    const deps = assembleDeps({
      env: { APP_URL, BETTER_AUTH_SECRET: SECRET, NODE_ENV: 'test' },
      appPool,
      authPool,
      encryptionKeys: ENCRYPTION_KEYS,
      mailer: { send: async (email) => void emails.push(email) },
      logger: createLogger((line) => logs.push(line)),
    });
    const authHandler = createAuthHandler(deps.auth);
    const auth = (method: string, path: string, body: unknown, o: Options = {}) =>
      authHandler(buildRequest(`${APP_URL}/api/auth${path}`, method, body, o)).then(toReply);
    harness = {
      db,
      pool: authPool,
      auth: deps.auth,
      deps,
      emails,
      logs,
      post: (path, body, o) => auth('POST', path, body, o),
      get: (path, o) => auth('GET', path, undefined, o),
      api: (method, path, body, o = {}) =>
        handleApiV1(deps, buildRequest(`${APP_URL}/api/v1${path}`, method, body, o)).then(toReply),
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
    await harness?.deps.db.destroy();
    await Promise.all(pools.map((p) => p.end().catch(() => undefined)));
  });
  return () => required(harness, 'harnais');
}

/** Inscription puis connexion, comme l'écran : renvoie le cookie de session. */
export async function enter(h: AuthHarness, email = newEmail(), password = 'mot-de-passe-1') {
  const ip = newIp();
  await h.post('/sign-up/email', { email, password, name: '' }, { ip });
  const signIn = await h.post('/sign-in/email', { email, password }, { ip });
  return { email, password, cookie: signIn.cookie ?? '', status: signIn.status };
}

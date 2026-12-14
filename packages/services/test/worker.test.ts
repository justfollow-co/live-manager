/**
 * Worker : boucle de la file, battement, planificateur, purge, arrêt propre, route de santé. Sur une base de test
 * neuve, avec le vrai rôle lm_worker (et lm_app pour la santé).
 */
import { randomUUID } from 'node:crypto';
import { Kysely, PostgresDialect } from 'kysely';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { createLogger, createPool, required, type DB } from '@live-manager/db';
import { describeDb, useTestDb, type TestDb } from '@live-manager/db/testing';
import { withDatabase } from '@live-manager/db/testing/global-setup';
import { checkHealth, WORKER_STALE_MS } from '../src/worker/health';
import { SYSTEM_JOBS, systemSchedule, type JobHandler } from '../src/worker/handlers';
import { createWorker, errorCode, retryDelayMs } from '../src/worker/runner';
import { loadWorkerEnv } from '../src/worker/env';
import { EnvError } from '../src/env';

const KEYS = `k1:${Buffer.alloc(32, 7).toString('base64')}`;

describe('variables du worker', () => {
  it('refuse de démarrer sans connexion ni clés, en nommant les variables sans leurs valeurs', () => {
    expect(() => loadWorkerEnv({ DATABASE_WORKER_URL: '' })).toThrow(EnvError);
    try {
      loadWorkerEnv({ DATABASE_WORKER_URL: 'pas-une-adresse', ENCRYPTION_KEYS: 'k1:court' });
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('DATABASE_WORKER_URL');
      expect(message).toContain('ENCRYPTION_KEYS');
      expect(message).not.toContain('pas-une-adresse');
      expect(message).not.toContain('court');
    }
    const env = loadWorkerEnv({
      DATABASE_WORKER_URL: 'postgres://lm_worker:x@127.0.0.1:5432/live_manager',
      ENCRYPTION_KEYS: KEYS,
    });
    expect(env.NODE_ENV).toBe('development');
  });
});

describe('recul et codes d’erreur', () => {
  it('30 s, 1 min, 2 min… plafonné à une heure', () => {
    expect([1, 2, 3].map(retryDelayMs)).toEqual([30_000, 60_000, 120_000]);
    expect(retryDelayMs(20)).toBe(3_600_000);
  });
  it('ne garde qu’un code court, jamais un message', () => {
    expect(errorCode(Object.assign(new Error('mot de passe : secret'), { code: '57P01' }))).toBe(
      '57P01',
    );
    expect(errorCode(new Error('adresse@exemple.test'))).toBe('error');
    expect(errorCode(Object.assign(new Error('x'), { code: 'avec des espaces' }))).toBe('error');
  });
  it('purge planifiée une fois par jour, à 3 h UTC', () => {
    expect(systemSchedule(new Date('2026-12-14T15:00:00Z'))).toEqual([
      {
        kind: SYSTEM_JOBS.purge,
        key: 'system.purge:2026-12-14',
        runAt: new Date('2026-12-14T03:00:00Z'),
      },
    ]);
  });
});

describeDb('worker sur la base', () => {
  const getDb = useTestDb();
  let db: TestDb;
  let workerPool: Pool;
  let appPool: Pool;
  let appDb: Kysely<DB>;
  const logs: string[] = [];
  const logger = createLogger((line) => logs.push(line));

  beforeAll(() => {
    db = getDb();
    const url = withDatabase(required(inject('adminUrl')), db.name);
    workerPool = createPool(url, { max: 4 });
    workerPool.on('connect', (c) => void c.query('set role lm_worker'));
    appPool = createPool(url, { max: 2 });
    appPool.on('connect', (c) => void c.query('set role lm_app'));
    appDb = new Kysely<DB>({ dialect: new PostgresDialect({ pool: appPool }) });
  });
  afterAll(async () => {
    await appDb.destroy();
    await workerPool.end();
  });
  beforeEach(async () => {
    logs.length = 0;
    await db.admin.query('delete from jobs');
  });

  const job = async (id: string) =>
    required(
      (
        await db.admin.query<{
          status: string;
          attempts: number;
          last_error_code: string | null;
          run_at: Date;
        }>('select status, attempts, last_error_code, run_at from jobs where id = $1', [id])
      ).rows[0],
    );
  const enqueue = async (kind: string, maxAttempts = 5) =>
    required(
      (
        await db.admin.query<{ id: string }>(
          'insert into jobs (kind, max_attempts) values ($1, $2) returning id',
          [kind, maxAttempts],
        )
      ).rows[0],
    ).id;
  const worker = (handlers: Record<string, JobHandler>, now?: () => Date) =>
    createWorker({ pool: workerPool, logger, workerId: `test-${randomUUID()}`, handlers, now });

  it('prend une tâche, la fait, la termine ; file vide : rien', async () => {
    const seen: string[] = [];
    const w = worker({ 'test.ok': async (j) => void seen.push(j.id) });
    const id = await enqueue('test.ok');
    expect(await w.tick()).toBe(true);
    expect(seen).toEqual([id]);
    expect((await job(id)).status).toBe('done');
    expect(await w.tick()).toBe(false);
  });

  it('une erreur remet la tâche en file avec un recul, sans message dans la file ni le journal', async () => {
    const w = worker({
      'test.fail': async () => {
        throw Object.assign(new Error('client@exemple.test : refus'), { code: 'upstream_429' });
      },
    });
    const id = await enqueue('test.fail');
    const before = Date.now();
    await w.tick();
    const row = await job(id);
    expect(row).toMatchObject({ status: 'queued', attempts: 1, last_error_code: 'upstream_429' });
    expect(row.run_at.getTime() - before).toBeGreaterThanOrEqual(29_000);
    expect(logs.join('\n')).not.toContain('exemple.test');
  });

  it('essais épuisés : échec définitif ; type inconnu : échec sans boucle', async () => {
    const w = worker({
      'test.fail': async () => {
        throw new Error('non');
      },
    });
    const once = await enqueue('test.fail', 1);
    await w.tick();
    expect(await job(once)).toMatchObject({ status: 'failed', last_error_code: 'error' });

    const unknown = await enqueue('test.inconnu', 1);
    await w.tick();
    expect(await job(unknown)).toMatchObject({ status: 'failed', last_error_code: 'unknown_kind' });
  });

  it('le planificateur dépose la purge une fois par jour ; le worker la fait', async () => {
    const day = new Date();
    const w = createWorker({
      pool: workerPool,
      logger,
      workerId: 'test-planificateur',
      now: () => day,
    });
    await w.schedule();
    await w.schedule();
    const key = `${SYSTEM_JOBS.purge}:${day.toISOString().slice(0, 10)}`;
    const rows = async () =>
      (await db.admin.query('select status from jobs where dedupe_key = $1', [key])).rows;
    expect(await rows()).toHaveLength(1);
    expect(await w.tick()).toBe(true);
    expect(await rows()).toEqual([{ status: 'done' }]);
    await w.schedule();
    expect(await rows()).toHaveLength(1);
    expect(logs.some((l) => l.includes('"context":"worker.purge"'))).toBe(true);
  });

  it('arrêt : plus aucune prise ; la tâche en cours finit dans le délai, sinon son bail la rendra', async () => {
    let release: () => void = () => undefined;
    let markStarted: () => void = () => undefined;
    const started = new Promise<void>((resolve) => (markStarted = resolve));
    const w = worker({
      'test.long': () =>
        new Promise<void>((done) => {
          release = done;
          markStarted();
        }),
    });
    const id = await enqueue('test.long');
    const running = w.tick();
    await started;
    const stopping = w.stop(5_000);
    release();
    expect(await stopping).toBe(true);
    await running;
    expect((await job(id)).status).toBe('done');
    await enqueue('test.long');
    expect(await w.tick()).toBe(false);

    await db.admin.query('delete from jobs');
    const stuck = worker({ 'test.bloque': () => new Promise<void>(() => undefined) });
    const blocked = await enqueue('test.bloque');
    void stuck.tick();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await stuck.stop(100)).toBe(false);
    expect((await job(blocked)).status).toBe('running');
  });

  it('santé : base, migrations et battement du worker ; un worker silencieux rend « indisponible »', async () => {
    await db.admin.query('delete from lm.worker_beats');
    expect(await checkHealth(appDb)).toEqual({
      ok: false,
      database: true,
      migrations: true,
      worker: false,
    });
    const w = worker({});
    await w.beat();
    expect((await checkHealth(appDb)).ok).toBe(true);
    const later = new Date(Date.now() + WORKER_STALE_MS + 1_000);
    expect((await checkHealth(appDb, later)).worker).toBe(false);

    const broken = createPool('postgres://lm_app:faux@127.0.0.1:1/aucune', { max: 1 });
    const brokenDb = new Kysely<DB>({ dialect: new PostgresDialect({ pool: broken }) });
    expect(await checkHealth(brokenDb, new Date(), 2_000)).toEqual({
      ok: false,
      database: false,
      migrations: false,
      worker: false,
    });
    await brokenDb.destroy();
  });
});

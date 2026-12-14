/**
 * Exploitation (0009) : battement du worker, état de santé, tâches du système planifiées une fois par période,
 * purge des lignes expirées. Tout passe par des fonctions : aucun rôle n'a de droit direct sur lm.worker_beats.
 */
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { LATEST_MIGRATION } from '../src/latest';
import { MIGRATIONS_DIR } from '../src/migrate';
import { required } from '../src/required';
import { createUser, describeDb, pgErrorCode, useTestDb, type TestDb } from './db';

it('LATEST_MIGRATION suit le dossier migrations/', () => {
  const versions = readdirSync(MIGRATIONS_DIR)
    .map((name) => /^(\d{4})_/.exec(name)?.[1])
    .filter((v): v is string => v !== undefined)
    .map(Number);
  expect(LATEST_MIGRATION).toBe(Math.max(...versions));
});

describeDb('exploitation', () => {
  const getDb = useTestDb();
  let db: TestDb;

  beforeAll(() => {
    db = getDb();
  });

  const health = (role: 'lm_app' | 'lm_worker') =>
    db.as(role, {}, async (c) =>
      required(
        (await c.query<{ last_beat: Date | null; migration: number }>('select * from lm.health()'))
          .rows[0],
      ),
    );

  it('battement : seul le worker le donne ; la santé lit le dernier battement et la migration appliquée', async () => {
    await db.admin.query('delete from lm.worker_beats');
    expect((await health('lm_app')).last_beat).toBeNull();
    expect((await health('lm_app')).migration).toBe(LATEST_MIGRATION);

    await db.asCommit('lm_worker', {}, (c) => c.query("select lm.worker_beat('worker-a')"));
    const beat = (await health('lm_app')).last_beat;
    expect(beat).toBeInstanceOf(Date);
    expect(Date.now() - (beat as Date).getTime()).toBeLessThan(60_000);

    expect(
      await pgErrorCode(db.as('lm_app', {}, (c) => c.query("select lm.worker_beat('x')"))),
    ).toBe('42501');
    for (const role of ['lm_app', 'lm_worker', 'lm_auth'] as const) {
      expect(
        await pgErrorCode(db.as(role, {}, (c) => c.query('select * from lm.worker_beats'))),
      ).toBe('42501');
    }
  });

  it('une tâche du système n’est déposée qu’une fois par clé, même déjà faite', async () => {
    const key = `system.purge:${randomUUID()}`;
    const schedule = () =>
      db.asCommit('lm_worker', {}, async (c) => {
        const { rows } = await c.query<{ ok: boolean }>(
          "select lm.schedule_system_job('system.purge', $1, now()) as ok",
          [key],
        );
        return required(rows[0]).ok;
      });
    expect(await schedule()).toBe(true);
    expect(await schedule()).toBe(false);
    await db.admin.query(
      "update jobs set status = 'done', finished_at = now() where dedupe_key = $1",
      [key],
    );
    expect(await schedule()).toBe(false);
    const { rows } = await db.admin.query('select 1 from jobs where dedupe_key = $1', [key]);
    expect(rows).toHaveLength(1);
    expect(
      await pgErrorCode(
        db.as('lm_app', {}, (c) =>
          c.query("select lm.schedule_system_job('system.purge', 'k', now())"),
        ),
      ),
    ).toBe('42501');
  });

  it('purge : seules les lignes expirées partent, et seul le worker peut la lancer', async () => {
    const user = await createUser(db);
    const day = 86_400_000;
    await db.admin.query(
      `insert into auth."session" ("expiresAt", token, "updatedAt", "userId") values
         (now() - interval '1 minute', $2, now(), $1), (now() + interval '1 day', $3, now(), $1)`,
      [user, `old-${randomUUID()}`, `live-${randomUUID()}`],
    );
    await db.admin.query(
      `insert into auth.verification (identifier, value, "expiresAt") values
         ('old', 'x', now() - interval '1 minute'), ('live', 'x', now() + interval '5 minutes')`,
    );
    await db.admin.query(
      `insert into auth.reset_link ("userId", token_hash, expires_at) values
         ($1, $2, now() - interval '1 minute'), ($1, $3, now() + interval '20 minutes')`,
      [user, `old-${randomUUID()}`, `live-${randomUUID()}`],
    );
    await db.admin.query(
      `insert into auth."rateLimit" (key, count, "lastRequest") values ($1, 1, $2), ($3, 1, $4)`,
      [`old-${randomUUID()}`, Date.now() - 2 * day, `live-${randomUUID()}`, Date.now()],
    );
    await db.admin.query(
      `insert into jobs (kind, status, finished_at) values
         ('system.purge', 'done', now() - interval '31 days'),
         ('system.purge', 'failed', now() - interval '31 days'),
         ('system.purge', 'done', now() - interval '1 day')`,
    );
    const before = await counts();

    expect(
      await pgErrorCode(db.as('lm_app', {}, (c) => c.query('select * from lm.purge_expired()'))),
    ).toBe('42501');
    const purged = await db.asCommit('lm_worker', {}, async (c) =>
      required((await c.query('select * from lm.purge_expired()')).rows[0]),
    );
    expect(purged).toEqual({
      sessions: 1,
      verifications: 1,
      reset_links: 1,
      rate_limits: 1,
      jobs: 2,
    });
    const after = await counts();
    for (const [table, n] of Object.entries(before)) {
      expect(after[table], table).toBe(n - (table === 'jobs' ? 2 : 1));
    }
  });

  async function counts(): Promise<Record<string, number>> {
    const { rows } = await db.admin.query<Record<string, number>>(
      `select (select count(*)::int from auth."session") as sessions,
              (select count(*)::int from auth.verification) as verifications,
              (select count(*)::int from auth.reset_link) as reset_links,
              (select count(*)::int from auth."rateLimit") as rate_limits,
              (select count(*)::int from jobs) as jobs`,
    );
    return required(rows[0]);
  }
});

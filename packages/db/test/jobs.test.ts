/**
 * File des tâches : une tâche interrompue (worker arrêté, serveur redémarré à 4 h) reprend, et n'est terminée
 * qu'une fois. L'ancien preneur, s'il se réveille, ne peut plus rien valider.
 */
import { beforeAll, expect, it } from 'vitest';
import { createUser, createWorkspace, describeDb, pgErrorCode, useTestDb, type TestDb } from './db';
import { required } from '../src/required';

type Job = {
  id: string;
  status: string;
  attempts: number;
  locked_by: string | null;
  workspace_id: string | null;
};

describeDb('file des tâches', () => {
  const getDb = useTestDb();
  let db: TestDb;
  let user: string;
  let ws: string;

  beforeAll(async () => {
    db = getDb();
    user = await createUser(db);
    ws = await createWorkspace(db, user);
  });

  const enqueue = (kind: string, dedupe: string | null = null) =>
    db.asCommit('lm_app', { userId: user }, (c) =>
      c.query<{ id: string }>(
        `insert into jobs (workspace_id, kind, dedupe_key) values ($1, $2, $3)
         on conflict (dedupe_key) where dedupe_key is not null and status in ('queued', 'running') do nothing
         returning id`,
        [ws, kind, dedupe],
      ),
    );
  const claim = (worker: string, lease = '5 minutes') =>
    db.asCommit(
      'lm_worker',
      {},
      async (c) =>
        (await c.query<Job>('select * from lm.claim_job($1, $2)', [worker, lease])).rows[0],
    );
  const call = (fn: string, ...args: unknown[]) =>
    db.asCommit('lm_worker', {}, async (c) => {
      const params = args.map((_, i) => `$${i + 1}`).join(', ');
      return (await c.query<{ ok: boolean }>(`select lm.${fn}(${params}) as ok`, args)).rows[0]?.ok;
    });
  const expireLease = (id: string) =>
    db.admin.query("update jobs set lease_until = now() - interval '1 second' where id = $1", [id]);
  const clear = () => db.admin.query('delete from jobs');

  it("l'application dépose une tâche ; une même tâche logique n'est jamais deux fois en attente", async () => {
    await clear();
    const first = await enqueue('sync.channel', 'sync:connexion-1');
    const second = await enqueue('sync.channel', 'sync:connexion-1');
    expect(first.rowCount).toBe(1);
    expect(second.rowCount).toBe(0);
  });

  it("l'application ne prend ni ne termine une tâche", async () => {
    for (const statement of [
      "select * from lm.claim_job('app', '1 minute')",
      'update jobs set status = $1',
    ]) {
      const code = await pgErrorCode(
        db.as('lm_app', { userId: user }, (c) =>
          c.query(statement, statement.includes('$1') ? ['done'] : []),
        ),
      );
      expect(code).toBe('42501');
    }
  });

  it('deux workers ne prennent jamais la même tâche', async () => {
    await clear();
    await enqueue('import.a');
    await enqueue('import.b');
    const [one, two, three] = await Promise.all([claim('w1'), claim('w2'), claim('w3')]);
    const taken = [one, two, three].filter(Boolean) as Job[];
    expect(taken).toHaveLength(2);
    expect(new Set(taken.map((j) => j.id)).size).toBe(2);
    expect(
      taken.every((j) => j.workspace_id === ws && j.status === 'running' && j.attempts === 1),
    ).toBe(true);
  });

  it('une tâche interrompue reprend après son bail et n’est terminée qu’une fois', async () => {
    await clear();
    await enqueue('sync.channel', 'sync:connexion-2');
    const first = await claim('worker-avant-redemarrage');
    expect(first?.attempts).toBe(1);
    // Le serveur redémarre : le worker disparaît sans rien dire. Personne ne reprend avant la fin du bail.
    expect(await claim('worker-apres-redemarrage')).toBeUndefined();
    await expireLease(required(first).id);
    const again = await claim('worker-apres-redemarrage');
    expect(again).toMatchObject({
      id: required(first).id,
      attempts: 2,
      locked_by: 'worker-apres-redemarrage',
    });
    // L'ancien preneur se réveille : il ne peut ni prolonger, ni terminer, ni échouer la tâche.
    expect(
      await call('extend_job', required(first).id, 'worker-avant-redemarrage', '5 minutes'),
    ).toBe(false);
    expect(await call('complete_job', required(first).id, 'worker-avant-redemarrage')).toBe(false);
    expect(
      await call('fail_job', required(first).id, 'worker-avant-redemarrage', 'x', '0 seconds'),
    ).toBe(false);
    // Le nouveau termine, une fois.
    expect(await call('complete_job', required(first).id, 'worker-apres-redemarrage')).toBe(true);
    expect(await call('complete_job', required(first).id, 'worker-apres-redemarrage')).toBe(false);
    const { rows } = await db.admin.query<Job>('select * from jobs');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'done', attempts: 2 });
    // Terminée, elle peut être redéposée (prochaine synchronisation).
    expect((await enqueue('sync.channel', 'sync:connexion-2')).rowCount).toBe(1);
  });

  it('un échec reprogramme la tâche, puis la marque en échec quand les essais sont épuisés', async () => {
    await clear();
    await db.admin.query(
      "insert into jobs (workspace_id, kind, max_attempts) values ($1, 'import.c', 2)",
      [ws],
    );
    const one = await claim('w');
    expect(await call('fail_job', required(one).id, 'w', 'http_500', '0 seconds')).toBe(true);
    const two = await claim('w');
    expect(two?.attempts).toBe(2);
    expect(await call('fail_job', required(two).id, 'w', 'http_500', '0 seconds')).toBe(true);
    expect(await claim('w')).toBeUndefined();
    const { rows } = await db.admin.query('select status, last_error_code from jobs');
    expect(rows[0]).toEqual({ status: 'failed', last_error_code: 'http_500' });
  });

  it('un bail expiré sur le dernier essai marque la tâche en échec au lieu de la reprendre', async () => {
    await clear();
    await db.admin.query(
      "insert into jobs (workspace_id, kind, max_attempts) values ($1, 'import.d', 1)",
      [ws],
    );
    const one = await claim('w');
    await expireLease(required(one).id);
    expect(await claim('w')).toBeUndefined();
    const { rows } = await db.admin.query('select status, last_error_code from jobs');
    expect(rows[0]).toEqual({ status: 'failed', last_error_code: 'lease_expired' });
  });

  it('les tâches du système sont déposées une fois par le worker et invisibles aux boutiques', async () => {
    await clear();
    await call('enqueue_system_job', 'system.purge', 'purge:quotidienne', new Date());
    await call('enqueue_system_job', 'system.purge', 'purge:quotidienne', new Date());
    const { rows } = await db.admin.query(
      'select count(*)::int as n from jobs where workspace_id is null',
    );
    expect(rows[0].n).toBe(1);
    const visible = await db.as('lm_app', { userId: user }, (c) => c.query('select 1 from jobs'));
    expect(visible.rowCount).toBe(0);
  });
});

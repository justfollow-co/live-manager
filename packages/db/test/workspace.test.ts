import { randomBytes } from 'node:crypto';
import { expect, it } from 'vitest';
import { createUser, createWorkspace, describeDb, pgErrorCode, useTestDb } from './db';

describeDb('création de la boutique', () => {
  const getDb = useTestDb();

  it('crée la boutique, son premier membre (propriétaire), le profil et le secret en une opération', async () => {
    const db = getDb();
    const user = await createUser(db);
    const ws = await createWorkspace(db, user, '  Ma boutique  ');
    const { rows } = await db.admin.query(
      `select w.name, w.currency, w.timezone, w.onboarding_step, w.vat_rate_bp,
              (select role from workspace_members where workspace_id = w.id and user_id = $2) as role,
              (select count(*)::int from profiles where id = $2) as profiles,
              (select key_id from workspace_secrets where workspace_id = w.id) as key_id
         from workspaces w where w.id = $1`,
      [ws, user],
    );
    expect(rows[0]).toEqual({
      name: 'Ma boutique',
      currency: 'EUR',
      timezone: 'Europe/Paris',
      onboarding_step: 'channels',
      vat_rate_bp: 2000,
      role: 'owner',
      profiles: 1,
      key_id: 'k1',
    });
  });

  it('une seule boutique par compte, même avec deux demandes simultanées', async () => {
    const db = getDb();
    const user = await createUser(db);
    const results = await Promise.allSettled([
      createWorkspace(db, user, 'Un'),
      createWorkspace(db, user, 'Deux'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason.code).toBe('23505');
    const { rows } = await db.admin.query(
      'select count(*)::int as n from workspace_members where user_id = $1',
      [user],
    );
    expect(rows[0].n).toBe(1);
  });

  it('rien n’est créé si une étape échoue (fuseau inconnu, nom vide)', async () => {
    const db = getDb();
    const user = await createUser(db);
    for (const [name, timezone, code] of [
      ['Boutique', 'Lune/Base', '22023'],
      ['   ', 'Europe/Paris', '23514'],
    ] as const) {
      const failed = await pgErrorCode(
        db.asCommit('lm_app', { userId: user }, (c) =>
          c.query("select lm.create_workspace(gen_random_uuid(), $1, $2, $3, 'k1')", [
            name,
            timezone,
            randomBytes(44),
          ]),
        ),
      );
      expect(failed).toBe(code);
    }
    const { rows } = await db.admin.query(
      `select (select count(*) from workspaces where owner_id = $1)::int as w,
              (select count(*) from profiles where id = $1)::int as p`,
      [user],
    );
    expect(rows[0]).toEqual({ w: 0, p: 0 });
  });

  it('le propriétaire modifie les réglages de sa boutique, pas sa devise ni sa version de données', async () => {
    const db = getDb();
    const user = await createUser(db);
    const ws = await createWorkspace(db, user);
    const updated = await db.asCommit('lm_app', { userId: user }, (c) =>
      c.query(
        "update workspaces set vat_registered = true, purchase_prices_include_vat = false, onboarding_step = 'done' where id = $1",
        [ws],
      ),
    );
    expect(updated.rowCount).toBe(1);
    for (const column of ['currency', 'data_version', 'owner_id', 'id']) {
      const code = await pgErrorCode(
        db.as('lm_app', { userId: user }, (c) =>
          c.query(`update workspaces set ${column} = ${column} where id = $1`, [ws]),
        ),
      );
      expect(code, column).toBe('42501');
    }
  });

  it('supprimer un compte supprime sa boutique et toutes ses données', async () => {
    const db = getDb();
    const user = await createUser(db);
    const ws = await createWorkspace(db, user);
    await db.admin.query(
      "insert into sales_channels (workspace_id, channel) values ($1, 'canal_a')",
      [ws],
    );
    await db.asCommit('lm_auth', {}, (c) =>
      c.query('delete from auth."user" where id = $1', [user]),
    );
    const { rows } = await db.admin.query(
      `select (select count(*) from workspaces where id = $1)::int as w,
              (select count(*) from sales_channels where workspace_id = $1)::int as c,
              (select count(*) from workspace_secrets where workspace_id = $1)::int as s`,
      [ws],
    );
    expect(rows[0]).toEqual({ w: 0, c: 0, s: 0 });
  });
});

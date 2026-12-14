/**
 * Adresse non confirmée et boutique créée par quelqu'un d'autre (0007, décision A du 14/12/2026) :
 * - sans adresse confirmée, la base refuse d'enregistrer une clé de plateforme ou une clé d'API ;
 * - « Je repars de zéro » ne laisse aucune ligne de l'ancienne boutique, dans aucune table, et ne touche pas aux
 *   autres boutiques.
 */
import { randomBytes } from 'node:crypto';
import { beforeAll, expect, it } from 'vitest';
import { createUser, createWorkspace, describeDb, pgErrorCode, useTestDb, type TestDb } from './db';
import { seedWorkspace } from './seed';

const insertConnection = (workspaceId: string) => ({
  text: `insert into channel_connections (workspace_id, channel, method, secret_ciphertext, secret_key_id)
         values ($1, 'canal_a', 'personal_token', $2, 'k1')`,
  values: [workspaceId, randomBytes(40)],
});

/** Lignes de chaque table publique qui appartiennent à la boutique (workspace_id, ou id pour workspaces). */
async function rowsOf(db: TestDb, workspaceId: string): Promise<Record<string, number>> {
  const { rows: tables } = await db.admin.query<{ name: string; column: string }>(
    `select t.tablename as name, c.column_name as column
       from pg_tables t
       join information_schema.columns c
         on c.table_schema = t.schemaname and c.table_name = t.tablename
        and c.column_name = case t.tablename when 'workspaces' then 'id' else 'workspace_id' end
      where t.schemaname = 'public'
      order by 1`,
  );
  const counts: Record<string, number> = {};
  for (const { name, column } of tables) {
    const { rows } = await db.admin.query<{ n: number }>(
      `select count(*)::int as n from public.${name} where ${column} = $1`,
      [workspaceId],
    );
    counts[name] = rows[0]?.n ?? -1;
  }
  return counts;
}

describeDb('adresse confirmée et reprise d’une boutique', () => {
  const getDb = useTestDb();
  let db: TestDb;
  beforeAll(() => {
    db = getDb();
  });

  it('sans adresse confirmée : aucune clé de plateforme ni clé d’API, même dans sa propre boutique', async () => {
    const user = await createUser(db);
    const ws = await createWorkspace(db, user);
    const q = insertConnection(ws);
    expect(await pgErrorCode(db.as('lm_app', { userId: user }, (c) => c.query(q)))).toBe('42501');
    expect(
      await pgErrorCode(
        db.as('lm_app', { userId: user }, (c) =>
          c.query("insert into api_keys (workspace_id, name, key_hash) values ($1, 'clé', $2)", [
            ws,
            'h'.repeat(64),
          ]),
        ),
      ),
    ).toBe('42501');

    // Une fois l'adresse confirmée, la même requête passe.
    await db.admin.query(`update auth."user" set "emailVerified" = true where id = $1`, [user]);
    await db.as('lm_app', { userId: user }, (c) => c.query(q));
  });

  it('sans adresse confirmée : une connexion existante ne peut pas recevoir une autre clé', async () => {
    const user = await createUser(db, { verified: true });
    const ws = await createWorkspace(db, user);
    await db.asCommit('lm_app', { userId: user }, (c) => c.query(insertConnection(ws)));
    await db.admin.query(`update auth."user" set "emailVerified" = false where id = $1`, [user]);
    const update = db.as('lm_app', { userId: user }, (c) =>
      c.query(
        "update channel_connections set secret_ciphertext = $2, secret_key_id = 'k2' where workspace_id = $1",
        [ws, randomBytes(40)],
      ),
    );
    expect(await pgErrorCode(update)).toBe('42501');
  });

  it('« Je repars de zéro » ne laisse aucune ligne de l’ancienne boutique, dans aucune des 26 tables', async () => {
    const user = await createUser(db);
    const ws = await createWorkspace(db, user, 'Boutique de l’inconnu');
    await seedWorkspace(db, ws, user);
    const other = await createUser(db);
    const otherWs = await createWorkspace(db, other, 'Autre');
    await seedWorkspace(db, otherWs, other);
    const otherBefore = await rowsOf(db, otherWs);

    const before = await rowsOf(db, ws);
    expect(Object.keys(before)).toHaveLength(25); // les 26 tables moins profiles, qui appartient à la personne
    // La graine remplit chaque table : sinon le test ne prouverait rien.
    for (const [table, n] of Object.entries(before)) expect(n, table).toBeGreaterThan(0);

    await db.asCommit('lm_app', { userId: user }, (c) =>
      c.query('select lm.restart_workspace($1)', [ws]),
    );

    const after = await rowsOf(db, ws);
    for (const [table, n] of Object.entries(after)) expect(n, table).toBe(0);
    expect(await rowsOf(db, otherWs)).toEqual(otherBefore);

    // Le profil (la personne) reste ; la boutique vide se crée comme pour un compte neuf.
    const { rows } = await db.admin.query('select 1 from profiles where id = $1', [user]);
    expect(rows).toHaveLength(1);
    const fresh = await createWorkspace(db, user, 'Ma boutique');
    expect(fresh).not.toBe(ws);
    expect(await rowsOf(db, fresh)).toMatchObject({
      workspaces: 1,
      workspace_members: 1,
      imports: 0,
    });
  });

  it('seul le propriétaire, avec un acteur déclaré, peut repartir de zéro', async () => {
    const owner = await createUser(db);
    const ws = await createWorkspace(db, owner);
    const stranger = await createUser(db);
    await createWorkspace(db, stranger);
    const restart = (userId?: string) =>
      db.as('lm_app', userId ? { userId } : {}, (c) =>
        c.query('select lm.restart_workspace($1)', [ws]),
      );
    expect(await pgErrorCode(restart(stranger))).toBe('42501');
    expect(await pgErrorCode(restart())).toBe('42501');
    const { rows } = await db.admin.query('select 1 from workspaces where id = $1', [ws]);
    expect(rows).toHaveLength(1);
  });
});

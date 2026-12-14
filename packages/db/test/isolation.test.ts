/**
 * Les tests de sécurité obligatoires (docs/04 §6, « Rôles et isolation ») :
 * 1. toute table de données a workspace_id et des politiques RLS ;
 * 2. deux comptes ne peuvent ni lire, ni créer, ni modifier, ni supprimer quoi que ce soit l'un chez l'autre,
 *    table par table — et le worker non plus, d'une boutique à l'autre ;
 * 3. une requête sans acteur déclaré ne lit rien et n'écrit rien.
 */
import { randomUUID } from 'node:crypto';
import { beforeAll, expect, it } from 'vitest';
import {
  createUser,
  createWorkspace,
  describeDb,
  pgErrorCode,
  useTestDb,
  type Role,
  type TestDb,
} from './db';
import { seedSystemJob, seedWorkspace } from './seed';
import { required } from '../src/required';

/** Tables rattachées à une boutique autrement que par workspace_id. */
const OWNER_COLUMN: Record<string, string> = { workspaces: 'id', profiles: 'id' };

type Table = {
  name: string;
  ownerColumn: string;
  pk: { name: string; type: string }[];
  identity: string[];
};

async function publicTables(db: TestDb): Promise<Table[]> {
  const { rows } = await db.admin.query<{ name: string }>(
    "select tablename as name from pg_tables where schemaname = 'public' order by tablename",
  );
  const tables: Table[] = [];
  for (const { name } of rows) {
    const pk = await db.admin.query<{ name: string; type: string }>(
      `select a.attname as name, format_type(a.atttypid, a.atttypmod) as type
         from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
        where i.indrelid = $1::regclass and i.indisprimary`,
      [`public.${name}`],
    );
    const identity = await db.admin.query<{ name: string }>(
      "select attname as name from pg_attribute where attrelid = $1::regclass and attidentity <> ''",
      [`public.${name}`],
    );
    tables.push({
      name,
      ownerColumn: OWNER_COLUMN[name] ?? 'workspace_id',
      pk: pk.rows,
      identity: identity.rows.map((r) => r.name),
    });
  }
  return tables;
}

/** Copie d'une ligne existante avec de nouvelles clés, prête à être insérée ailleurs. */
async function copyRow(
  db: TestDb,
  table: Table,
  ownerValue: string,
): Promise<Record<string, unknown>> {
  const { rows } = await db.admin.query<{ row: Record<string, unknown> }>(
    `select to_jsonb(t) as row from ${table.name} t where ${table.ownerColumn} = $1 limit 1`,
    [ownerValue],
  );
  const row = Object.fromEntries(
    Object.entries(required(rows[0]).row).filter(([column]) => !table.identity.includes(column)),
  );
  for (const { name, type } of table.pk) {
    if (name === table.ownerColumn || table.identity.includes(name)) continue;
    if (type === 'uuid') row[name] = randomUUID();
    else if (type === 'text') row[name] = `${String(row[name])}-copie`;
    else if (type === 'date') row[name] = '2001-01-01';
  }
  return row;
}

function insertCopy(
  c: { query: (t: string, v: unknown[]) => Promise<unknown> },
  table: string,
  row: object,
) {
  const columns = Object.keys(row)
    .map((k) => `"${k}"`)
    .join(', ');
  return c.query(
    `insert into ${table} (${columns}) select ${columns} from jsonb_populate_record(null::${table}, $1)`,
    [JSON.stringify(row)],
  );
}

describeDb('isolation par boutique', () => {
  const getDb = useTestDb();
  let db: TestDb;
  let tables: Table[];
  const A = { user: '', ws: '' };
  const B = { user: '', ws: '' };

  beforeAll(async () => {
    db = getDb();
    // Adresses confirmées : un refus ici vient de l'isolation, pas de la règle de l'adresse (0007).
    A.user = await createUser(db, { verified: true });
    B.user = await createUser(db, { verified: true });
    A.ws = await createWorkspace(db, A.user, 'Boutique A');
    B.ws = await createWorkspace(db, B.user, 'Boutique B');
    await seedWorkspace(db, A.ws, A.user);
    await seedWorkspace(db, B.ws, B.user);
    await seedSystemJob(db);
    tables = await publicTables(db);
  });

  const ownerValue = (t: Table, side: typeof A) => (t.name === 'profiles' ? side.user : side.ws);

  it('chaque table de données a sa colonne de boutique, la RLS active et des politiques', async () => {
    // 26 tables de données : en ajouter une oblige à lui donner sa ligne de test (seed.ts) et ses politiques.
    expect(tables).toHaveLength(26);
    for (const t of tables) {
      const column = await db.admin.query(
        'select 1 from information_schema.columns where table_schema = $1 and table_name = $2 and column_name = $3',
        ['public', t.name, t.ownerColumn],
      );
      expect(column.rowCount, `${t.name}.${t.ownerColumn}`).toBe(1);
      const { rows } = await db.admin.query<{ rls: boolean; owner: string; policies: number }>(
        `select c.relrowsecurity as rls, pg_get_userbyid(c.relowner) as owner,
                (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
           from pg_class c where c.oid = $1::regclass`,
        [`public.${t.name}`],
      );
      expect(rows[0], t.name).toEqual({
        rls: true,
        owner: 'lm_owner',
        policies: expect.any(Number),
      });
      expect(required(rows[0]).policies, `politiques de ${t.name}`).toBeGreaterThan(0);
    }
  });

  it('chaque table a une ligne de test dans chaque boutique (sinon : compléter test/seed.ts)', async () => {
    for (const t of tables) {
      for (const side of [A, B]) {
        const { rows } = await db.admin.query<{ n: number }>(
          `select count(*)::int as n from ${t.name} where ${t.ownerColumn} = $1`,
          [ownerValue(t, side)],
        );
        expect(required(rows[0]).n, `${t.name} pour ${side === A ? 'A' : 'B'}`).toBeGreaterThan(0);
      }
    }
  });

  const actors: {
    role: Role;
    label: string;
    actor: () => { userId?: string; workspaceId?: string };
  }[] = [
    { role: 'lm_app', label: 'un compte', actor: () => ({ userId: A.user }) },
    { role: 'lm_worker', label: 'le worker', actor: () => ({ workspaceId: A.ws }) },
  ];

  for (const { role, label, actor } of actors) {
    it(`${label} ne lit que sa boutique, et la lit bien`, async () => {
      for (const t of tables) {
        if (role === 'lm_worker' && t.name === 'profiles') continue; // le worker n'a aucun droit sur les profils
        const seen = await db.as(role, actor(), async (c) => {
          const visible = await c.query<{ n: number; other: number }>(
            `select count(*)::int as n, count(*) filter (where ${t.ownerColumn} is distinct from $1)::int as other
               from ${t.name}`,
            [ownerValue(t, A)],
          );
          return required(visible.rows[0]);
        });
        expect(seen.other, `${label} voit ${seen.other} ligne(s) d'ailleurs dans ${t.name}`).toBe(
          0,
        );
        expect(seen.n, `${label} ne voit pas sa propre ligne de ${t.name}`).toBeGreaterThan(0);
      }
    });

    it(`${label} ne crée rien dans l'autre boutique`, async () => {
      for (const t of tables) {
        const row = await copyRow(db, t, ownerValue(t, B));
        const code = await pgErrorCode(db.as(role, actor(), (c) => insertCopy(c, t.name, row)));
        expect(code, `insertion dans ${t.name} de B`).toBe('42501');
      }
    });

    it(`${label} ne modifie ni ne supprime rien dans l'autre boutique`, async () => {
      for (const t of tables) {
        for (const statement of [
          `update ${t.name} set ${t.ownerColumn} = ${t.ownerColumn} where ${t.ownerColumn} = $1`,
          `delete from ${t.name} where ${t.ownerColumn} = $1`,
        ]) {
          const outcome = await db
            .as(role, actor(), (c) => c.query(statement, [ownerValue(t, B)]))
            .then(
              (r) => r.rowCount,
              (e: { code?: string }) => e.code,
            );
          expect([0, '42501'], `${statement} (${label})`).toContain(outcome);
        }
      }
      // Et rien n'a bougé chez B.
      for (const t of tables) {
        const { rows } = await db.admin.query<{ n: number }>(
          `select count(*)::int as n from ${t.name} where ${t.ownerColumn} = $1`,
          [ownerValue(t, B)],
        );
        expect(required(rows[0]).n, t.name).toBeGreaterThan(0);
      }
    });

    it(`${label} ne déplace pas ses lignes vers l'autre boutique`, async () => {
      for (const t of tables.filter((x) => x.ownerColumn === 'workspace_id')) {
        const code = await pgErrorCode(
          db.as(role, actor(), (c) =>
            c.query(`update ${t.name} set workspace_id = $1 where workspace_id = $2`, [B.ws, A.ws]),
          ),
        );
        expect(code, `déplacement dans ${t.name} (${label})`).toBe('42501');
      }
    });
  }

  it("le worker d'une boutique ne voit rien d'une autre, ni les tâches du système", async () => {
    const jobs = await db.as('lm_worker', { workspaceId: B.ws }, (c) =>
      c.query<{ workspace_id: string | null }>('select workspace_id from jobs'),
    );
    expect(jobs.rows.map((r) => r.workspace_id)).toEqual([B.ws]);
  });

  it('A ne peut pas s’ajouter comme membre de la boutique de B, ni changer son propre rôle', async () => {
    const join = await pgErrorCode(
      db.as('lm_app', { userId: A.user }, (c) =>
        c.query(
          "insert into workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner')",
          [B.ws, A.user],
        ),
      ),
    );
    expect(join).toBe('42501');
    const joinOwn = await pgErrorCode(
      db.as('lm_app', { userId: A.user }, (c) =>
        c.query(
          "insert into workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner')",
          [A.ws, B.user],
        ),
      ),
    );
    expect(joinOwn).toBe('42501');
    const promote = await pgErrorCode(
      db.as('lm_app', { userId: A.user }, (c) =>
        c.query('update workspace_members set role = role where user_id = $1', [A.user]),
      ),
    );
    expect(promote).toBe('42501');
    const leave = await pgErrorCode(
      db.as('lm_app', { userId: A.user }, (c) =>
        c.query('delete from workspace_members where user_id = $1', [A.user]),
      ),
    );
    expect(leave).toBe('42501');
    const takeOver = await pgErrorCode(
      db.as('lm_app', { userId: A.user }, (c) =>
        c.query('update workspaces set owner_id = $1 where id = $2', [A.user, A.ws]),
      ),
    );
    expect(takeOver).toBe('42501');
  });

  it('l’application ne relit jamais un secret chiffré, le worker si (pour sa boutique)', async () => {
    for (const table of ['channel_connections', 'webhook_endpoints']) {
      const app = await pgErrorCode(
        db.as('lm_app', { userId: A.user }, (c) =>
          c.query(`select secret_ciphertext from ${table}`),
        ),
      );
      expect(app, table).toBe('42501');
      const worker = await db.as('lm_worker', { workspaceId: A.ws }, (c) =>
        c.query(`select secret_ciphertext from ${table}`),
      );
      expect(worker.rowCount, table).toBe(1);
    }
  });

  it('tables de comptes (Better Auth et lien de réinitialisation) : liste connue, accessibles par lm_auth seulement', async () => {
    const { rows } = await db.admin.query<{ name: string; owner: string }>(
      `select c.relname as name, pg_get_userbyid(c.relowner) as owner
         from pg_class c join pg_namespace s on s.oid = c.relnamespace
        where s.nspname = 'auth' and c.relkind = 'r' order by 1`,
    );
    expect(rows.map((r) => r.name)).toEqual([
      'account',
      'rateLimit',
      'reset_link',
      'session',
      'user',
      'verification',
    ]);
    expect(new Set(rows.map((r) => r.owner))).toEqual(new Set(['lm_owner']));
    const grants = await db.admin.query<{ grantee: string; table_name: string }>(
      `select distinct grantee, table_name from information_schema.role_table_grants
        where table_schema = 'auth' and grantee <> 'lm_owner'`,
    );
    expect(new Set(grants.rows.map((g) => g.grantee))).toEqual(new Set(['lm_auth']));
    const columns = await db.admin.query(
      `select 1 from information_schema.column_privileges
        where table_schema = 'auth' and grantee not in ('lm_owner', 'lm_auth')`,
    );
    expect(columns.rowCount).toBe(0);
    // Aucune fonction, aucune séquence du schéma auth ouverte à un autre rôle.
    const other = await db.admin.query(
      `select 1 from information_schema.routine_privileges where routine_schema = 'auth' and grantee <> 'lm_owner'
       union all
       select 1 from information_schema.usage_privileges where object_schema = 'auth' and grantee not in ('lm_owner', 'lm_auth')`,
    );
    expect(other.rowCount).toBe(0);
  });

  it('lm_auth ne crée rien dans le schéma auth (pas de table cachée hors migrations)', async () => {
    const code = await pgErrorCode(
      db.as('lm_auth', {}, (c) => c.query('create table auth.cachee (id int)')),
    );
    expect(code).toBe('42501');
  });

  it("ni l'application ni le worker n'ont accès aux comptes (schéma auth)", async () => {
    for (const role of ['lm_app', 'lm_worker'] as const) {
      for (const table of [
        '"user"',
        'session',
        'account',
        'verification',
        '"rateLimit"',
        'reset_link',
      ]) {
        const code = await pgErrorCode(
          db.as(role, { userId: A.user }, (c) => c.query(`select 1 from auth.${table}`)),
        );
        expect(code, `${role} → auth.${table}`).toBe('42501');
      }
    }
    const authOnData = await pgErrorCode(
      db.as('lm_auth', {}, (c) => c.query('select 1 from public.workspaces')),
    );
    expect(authOnData).toBe('42501');
  });

  it('sans acteur déclaré, une requête ne lit rien et n’écrit rien', async () => {
    for (const role of ['lm_app', 'lm_worker'] as const) {
      for (const t of tables) {
        const read = await db
          .as(role, {}, (c) => c.query<{ n: number }>(`select count(*)::int as n from ${t.name}`))
          .then(
            (r) => required(r.rows[0]).n,
            (e: { code?: string }) => e.code,
          );
        expect([0, '42501'], `${role} lit ${t.name} sans acteur`).toContain(read);
        const row = await copyRow(db, t, ownerValue(t, A));
        const write = await pgErrorCode(db.as(role, {}, (c) => insertCopy(c, t.name, row)));
        expect(write, `${role} écrit dans ${t.name} sans acteur`).toBe('42501');
      }
    }
    const created = await pgErrorCode(
      db.as('lm_app', {}, (c) =>
        c.query(
          "select lm.create_workspace(gen_random_uuid(), 'X', 'Europe/Paris', '\\x00', 'k1')",
        ),
      ),
    );
    expect(created).toBe('42501');
  });

  it("un acteur vide ou réinitialisé vaut l'absence d'acteur", async () => {
    const n = await db.as('lm_app', {}, async (c) => {
      await c.query("select set_config('app.user_id', '', true)");
      return (await c.query<{ n: number }>('select count(*)::int as n from workspaces')).rows[0]?.n;
    });
    expect(n).toBe(0);
  });
});

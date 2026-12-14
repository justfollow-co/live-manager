import { expect, it } from 'vitest';
import { appliedVersion, loadMigrations, migrate } from '../src/migrate';
import { ROLES } from '../src/roles';
import { describeDb, useTestDb } from './db';

describeDb('rôles et migrations', () => {
  const getDb = useTestDb();

  it("aucun rôle de l'application n'a de privilège d'administration ni ne contourne la RLS", async () => {
    const { rows } = await getDb().admin.query(
      `select rolname, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication, rolinherit
         from pg_roles where rolname = any($1) order by rolname`,
      [Object.values(ROLES)],
    );
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      expect(r, r.rolname).toMatchObject({
        rolsuper: false,
        rolbypassrls: false,
        rolcreaterole: false,
        rolcreatedb: false,
        rolreplication: false,
        rolinherit: false,
      });
    }
  });

  it("l'application, le worker et les comptes ne possèdent aucun objet ; lm_owner possède tout", async () => {
    const { rows } = await getDb().admin.query<{ owner: string; n: number }>(
      `select pg_get_userbyid(c.relowner) as owner, count(*)::int as n
         from pg_class c join pg_namespace s on s.oid = c.relnamespace
        where s.nspname in ('public', 'auth', 'lm')
        group by 1`,
    );
    expect(rows).toEqual([{ owner: 'lm_owner', n: expect.any(Number) }]);
    const fns = await getDb().admin.query<{ owner: string }>(
      `select distinct pg_get_userbyid(p.proowner) as owner from pg_proc p
         join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'lm'`,
    );
    expect(fns.rows).toEqual([{ owner: 'lm_owner' }]);
  });

  it('personne ne peut exécuter les fonctions de la base sans droit explicite', async () => {
    const { rows } = await getDb().admin.query<{ fn: string }>(
      `select p.proname as fn from pg_proc p join pg_namespace s on s.oid = p.pronamespace
        where s.nspname = 'lm' and has_function_privilege('public', p.oid, 'execute')`,
    );
    expect(rows).toEqual([]);
  });

  it('migrer deux fois ne change rien ; la version appliquée est la dernière du dépôt', async () => {
    const migrations = await loadMigrations();
    const client = await getDb().admin.connect();
    try {
      const again = await migrate(client, migrations);
      expect(again.applied).toEqual([]);
      expect(await appliedVersion(client)).toBe(migrations.at(-1)?.version);
    } finally {
      client.release();
    }
  });

  it('une migration modifiée après coup est refusée', async () => {
    const migrations = await loadMigrations();
    const tampered = migrations.map((m, i) => (i === 0 ? { ...m, checksum: 'autre' } : m));
    const client = await getDb().admin.connect();
    try {
      await expect(migrate(client, tampered)).rejects.toThrow(/modifiée après avoir été appliquée/);
    } finally {
      client.release();
    }
  });
});

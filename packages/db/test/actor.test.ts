import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Kysely, PostgresDialect, sql } from 'kysely';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';
import { withUser, withWorkspace } from '../src/actor';
import { generateTypes, TYPES_FILE } from '../src/cli/types';
import { createPool, parseSafeInteger } from '../src/pool';
import type { DB } from '../src/types.gen';
import { createUser, createWorkspace, describeDb, useTestDb, type TestDb } from './db';
import { withDatabase } from './global-setup';
import { required } from '../src/required';

it('lit un bigint en entier exact, et refuse une valeur qui ne tiendrait pas', () => {
  expect(parseSafeInteger('9007199254740991')).toBe(Number.MAX_SAFE_INTEGER);
  expect(parseSafeInteger('-1250')).toBe(-1250);
  expect(() => parseSafeInteger('9007199254740993')).toThrow(/hors limites/);
});

describeDb('acteur déclaré par transaction (Kysely)', () => {
  const getDb = useTestDb();
  let db: TestDb;
  let app: Kysely<DB>;
  let worker: Kysely<DB>;
  let user: string;
  let ws: string;

  beforeAll(async () => {
    db = getDb();
    user = await createUser(db);
    ws = await createWorkspace(db, user);
    await createWorkspace(db, await createUser(db), 'Autre');
    await db.admin.query(
      "insert into payouts (workspace_id, channel, payout_id, amount_cents, completed_on) values ($1, 'canal_a', 'v', 9007199254740991, '2026-12-14')",
      [ws],
    );
    // Connexions qui se comportent comme lm_app et lm_worker (SET ROLE à chaque connexion).
    const url = withDatabase(required(inject('adminUrl')), db.name);
    const asRole = (role: string) => {
      const pool = createPool(url, { max: 2 });
      pool.on('connect', (c) => void c.query(`set role ${role}`));
      return new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
    };
    app = asRole('lm_app');
    worker = asRole('lm_worker');
  });

  // Enregistré après useTestDb : exécuté avant la suppression de la base.
  afterAll(async () => {
    await app.destroy();
    await worker.destroy();
  });

  it("l'application voit sa boutique dans la transaction, et plus rien après", async () => {
    const names = await withUser(app, user, (tx) =>
      tx.selectFrom('workspaces').select('name').execute(),
    );
    expect(names).toEqual([{ name: 'Boutique' }]);
    const after = await app.selectFrom('workspaces').select('name').execute();
    expect(after).toEqual([]);
    const setting = await sql<{
      v: string | null;
    }>`select current_setting('app.user_id', true) as v`.execute(app);
    expect([null, '']).toContain(required(setting.rows[0]).v);
  });

  it('le worker agit pour une seule boutique ; montants et dates arrivent sans perte', async () => {
    const rows = await withWorkspace(worker, ws, (tx) =>
      tx.selectFrom('payouts').select(['amount_cents', 'completed_on']).execute(),
    );
    expect(rows).toEqual([{ amount_cents: Number.MAX_SAFE_INTEGER, completed_on: '2026-12-14' }]);
  });

  it('refuse un acteur qui n’est pas un identifiant', async () => {
    await expect(withUser(app, "x' or true --", async () => 1)).rejects.toThrow(/Acteur invalide/);
    await expect(withWorkspace(worker, '', async () => 1)).rejects.toThrow(/Acteur invalide/);
  });

  it('les types générés sont à jour (sinon : pnpm db:types)', async () => {
    const out = join(tmpdir(), `lm-types-${randomBytes(4).toString('hex')}.ts`);
    await generateTypes(required(inject('adminUrl')), out);
    expect(await readFile(out, 'utf8')).toBe(await readFile(TYPES_FILE, 'utf8'));
  });
});

/**
 * Une ligne dans chaque table de données pour une boutique, écrite en administrateur (hors RLS). Les tests
 * d'isolation vérifient qu'une boutique ne voit et ne touche jamais celles d'une autre ; un test échoue si une
 * table nouvelle n'a pas sa ligne ici.
 */
import { randomBytes } from 'node:crypto';
import type { TestDb } from './db';

export async function seedWorkspace(
  db: TestDb,
  workspaceId: string,
  userId: string,
): Promise<void> {
  const q = (text: string, values: unknown[] = []) => db.admin.query(text, values);
  const one = async (text: string, values: unknown[] = []): Promise<string> =>
    (await q(text, values)).rows[0].id as string;
  const w = workspaceId;
  const hash = (s: string) => s.repeat(64).slice(0, 64);

  await q(
    "insert into sales_channels (workspace_id, channel, manual_fee_rate_bp) values ($1, 'canal_a', 1200)",
    [w],
  );
  const connection = await one(
    `insert into channel_connections (workspace_id, channel, method, secret_ciphertext, secret_key_id, token_last4, created_by)
     values ($1, 'canal_a', 'personal_token', $2, 'k1', 'abcd', $3) returning id`,
    [w, randomBytes(40), userId],
  );
  const run = await one(
    "insert into sync_runs (workspace_id, connection_id, kind) values ($1, $2, 'backfill') returning id",
    [w, connection],
  );
  const imp = await one(
    `insert into imports (workspace_id, channel, kind, source, sync_run_id, file_sha256, created_by)
     values ($1, 'canal_a', 'orders', 'api', $2, $3, $4) returning id`,
    [w, run, hash('a'), userId],
  );
  const article = await one(
    "insert into articles (workspace_id, name) values ($1, 'Robe') returning id",
    [w],
  );
  const variant = await one(
    "insert into article_variants (workspace_id, article_id, sku) values ($1, $2, 'ROBE-1') returning id",
    [w, article],
  );
  await q(
    "insert into variant_costs (workspace_id, variant_id, effective_from, purchase_price_cents, price_includes_vat) values ($1, $2, '2026-01-01', 900, true)",
    [w, variant],
  );
  await q(
    "insert into stock_movements (workspace_id, variant_id, kind, qty) values ($1, $2, 'initial', 5)",
    [w, variant],
  );
  const listing = await one(
    `insert into listings (workspace_id, channel, listing_key, variant_id, first_seen_import_id, match_status)
     values ($1, 'canal_a', 'cle-1', $2, $3, 'auto_sku') returning id`,
    [w, variant, imp],
  );
  await q('update articles set created_from_listing_id = $2 where id = $1', [article, listing]);
  await q(
    `insert into order_lines (workspace_id, channel, order_id, listing_key, import_id, listing_id, qty, buyer_hash)
     values ($1, 'canal_a', 'commande-1', 'cle-1', $2, $3, 1, $4)`,
    [w, imp, listing, hash('b')],
  );
  await q(
    `insert into settlement_lines (workspace_id, channel, line_key, import_id, total_settlement_cents)
     values ($1, 'canal_a', 'ligne-1', $2, 1000)`,
    [w, imp],
  );
  await q(
    "insert into payouts (workspace_id, channel, payout_id, amount_cents) values ($1, 'canal_a', 'v-1', 1000)",
    [w],
  );
  await q(
    "insert into live_sessions (workspace_id, channel, starts_at, live_day, source) values ($1, 'canal_a', now(), current_date, 'detected')",
    [w],
  );
  await q(
    "insert into ads_entries (workspace_id, channel, platform, entered_on, cumulative_total_cents) values ($1, 'canal_a', 'pub', current_date, 100)",
    [w],
  );
  await q("insert into api_keys (workspace_id, name, key_hash) values ($1, 'clé', $2)", [
    w,
    hash(w.slice(0, 1)) + w,
  ]);
  const endpoint = await one(
    `insert into webhook_endpoints (workspace_id, url, secret_ciphertext, secret_key_id)
     values ($1, 'https://exemple.test/hook', $2, 'k1') returning id`,
    [w, randomBytes(40)],
  );
  await q(
    "insert into webhook_deliveries (workspace_id, endpoint_id, event, payload) values ($1, $2, 'stock.changed', '{}')",
    [w, endpoint],
  );
  const link = await one(
    "insert into connector_links (workspace_id, kind) values ($1, 'boutique') returning id",
    [w],
  );
  await q(
    "insert into external_mappings (workspace_id, variant_id, connector_link_id, external_id) values ($1, $2, $3, 'x-1')",
    [w, variant, link],
  );
  await q("insert into audit_log (workspace_id, actor, action) values ($1, 'test', 'seed')", [w]);
  await q("insert into subscriptions (workspace_id, plan) values ($1, 'gratuit')", [w]);
  await q("insert into jobs (workspace_id, kind, dedupe_key) values ($1, 'sync.channel', $2)", [
    w,
    `sync:${connection}`,
  ]);
}

/** Tâche du système, sans boutique : personne ne doit la voir par une requête. */
export async function seedSystemJob(db: TestDb): Promise<void> {
  await db.admin.query("insert into jobs (workspace_id, kind) values (null, 'system.purge')");
}

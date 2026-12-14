-- Connexions, imports, catalogue, fiches, lignes de commande et de règlement, lives, publicité (docs/04 §6).
-- Montants en centimes (bigint), identifiants des plateformes en text, dates en timestamptz.
-- Toute référence entre tables inclut workspace_id (clé étrangère composée) : une ligne d'une boutique ne peut
-- jamais pointer vers une ligne d'une autre, même par erreur de code.

-- Connexion d'un canal par API. secret_ciphertext : AES-256-GCM côté application (nonce ‖ chiffré ‖ étiquette),
-- secret_key_id : identifiant de la clé de chiffrement (docs/04 §8). lm_app peut l'écrire, jamais le relire.
create table public.channel_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel text not null check (channel ~ '^[a-z][a-z0-9_]{1,31}$'),
  method text not null check (method in ('personal_token', 'oauth')),
  secret_ciphertext bytea,
  secret_key_id text,
  token_last4 text check (length(token_last4) <= 4),
  scopes text[] not null default '{}',
  expires_at timestamptz,
  external_account_id text,
  status text not null default 'active' check (status in ('active', 'needs_reconnect', 'expiring', 'disabled')),
  sync_cursor jsonb,
  last_sync_at timestamptz,
  last_error_code text,
  created_by uuid references auth."user" (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, channel),
  check ((secret_ciphertext is null) = (secret_key_id is null))
);
select lm.tenant_table('public.channel_connections', 'insert, update, delete', 'select, update');
grant select (id, workspace_id, channel, method, secret_key_id, token_last4, scopes, expires_at, external_account_id,
  status, sync_cursor, last_sync_at, last_error_code, created_by, created_at)
  on public.channel_connections to lm_app;

create table public.sync_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  connection_id uuid not null,
  kind text not null check (kind in ('backfill', 'incremental', 'manual', 'webhook')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
  requests integer not null default 0,
  orders_upserted integer not null default 0,
  error_code text,
  unique (workspace_id, id),
  foreign key (workspace_id, connection_id)
    references public.channel_connections (workspace_id, id) on delete cascade
);
select lm.tenant_table('public.sync_runs', 'select', 'select, insert, update');

create table public.imports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel text not null,
  kind text not null,
  source text not null check (source in ('file', 'api')),
  sync_run_id uuid,
  file_name text,
  file_sha256 text check (file_sha256 ~ '^[0-9a-f]{64}$'),
  covers_from timestamptz,
  covers_to timestamptz,
  rows integer not null default 0,
  orders integer not null default 0,
  is_partial boolean not null default false,
  has_cancellations boolean not null default false,
  stats jsonb not null default '{}'::jsonb,
  created_by uuid references auth."user" (id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (workspace_id, id),
  foreign key (workspace_id, sync_run_id) references public.sync_runs (workspace_id, id) on delete set null (sync_run_id)
);
-- Idempotence (docs/04 §4) : un même fichier n'est importé qu'une fois par boutique.
create unique index imports_file_once on public.imports (workspace_id, file_sha256)
  where file_sha256 is not null and deleted_at is null;
select lm.tenant_table('public.imports', 'select, insert, update, delete', 'select, insert, update');

-- Le catalogue du vendeur
create table public.articles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null,
  is_gift boolean not null default false,
  archived boolean not null default false,
  created_from_listing_id uuid,
  created_at timestamptz not null default now(),
  unique (workspace_id, id)
);
select lm.tenant_table('public.articles', 'select, insert, update, delete', 'select, insert, update');

create table public.article_variants (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  article_id uuid not null,
  sku text,
  color text,
  size text,
  stock_alert_threshold integer check (stock_alert_threshold >= 0),
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, article_id) references public.articles (workspace_id, id) on delete cascade
);
create index article_variants_sku_idx on public.article_variants (workspace_id, sku);
select lm.tenant_table('public.article_variants', 'select, insert, update, delete', 'select, insert, update');

create table public.variant_costs (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  variant_id uuid not null,
  effective_from date not null,
  purchase_price_cents bigint not null check (purchase_price_cents >= 0),
  price_includes_vat boolean not null,
  primary key (workspace_id, variant_id, effective_from),
  foreign key (workspace_id, variant_id) references public.article_variants (workspace_id, id) on delete cascade
);
select lm.tenant_table('public.variant_costs', 'select, insert, update, delete', 'select');

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  variant_id uuid not null,
  at timestamptz not null default now(),
  kind text not null check (kind in ('initial', 'restock', 'inventory', 'adjustment')),
  qty integer not null,
  note text,
  foreign key (workspace_id, variant_id) references public.article_variants (workspace_id, id) on delete cascade
);
select lm.tenant_table('public.stock_movements', 'select, insert, update, delete', 'select');

-- La façon dont chaque canal connaît un article
create table public.listings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel text not null,
  listing_key text not null,
  external_sku_id text,
  seller_sku text,
  title text,
  variation text,
  last_unit_price_cents bigint,
  first_seen_import_id uuid,
  first_sold_at timestamptz,
  variant_id uuid,
  match_status text not null default 'unmatched'
    check (match_status in ('auto_sku', 'confirmed', 'suggested', 'manual', 'unmatched')),
  rejected_variant_ids uuid[] not null default '{}',
  unique (workspace_id, id),
  unique (workspace_id, channel, listing_key),
  foreign key (workspace_id, variant_id) references public.article_variants (workspace_id, id) on delete set null (variant_id),
  foreign key (workspace_id, first_seen_import_id) references public.imports (workspace_id, id) on delete set null (first_seen_import_id)
);
select lm.tenant_table('public.listings', 'select, insert, update, delete', 'select, insert, update');

alter table public.articles
  add foreign key (workspace_id, created_from_listing_id)
  references public.listings (workspace_id, id) on delete set null (created_from_listing_id);

-- Lignes de commande. Aucune donnée personnelle (CLAUDE.md, règle 4) : l'acheteuse n'existe ici que par
-- buyer_hash, empreinte HMAC calculée côté serveur (docs/04 §5).
create table public.order_lines (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel text not null,
  order_id text not null,
  listing_key text not null,
  import_id uuid,
  listing_id uuid,
  title text,
  variation text,
  qty integer not null,
  unit_price_cents bigint,
  subtotal_before_cents bigint,
  platform_discount_cents bigint,
  seller_discount_cents bigint,
  line_paid_cents bigint,
  is_gift boolean not null default false,
  buy_format text,
  unit_cost_hint_cents bigint,
  created_at timestamptz,
  paid_at timestamptz,
  shipped_at timestamptz,
  delivered_at timestamptz,
  cancelled_at timestamptz,
  is_cancelled boolean not null default false,
  never_paid boolean not null default false,
  cancel_by text,
  cancel_reason text,
  status_raw text,
  order_amount_cents bigint,
  shipping_paid_cents bigint,
  shipping_original_cents bigint,
  shipping_seller_discount_cents bigint,
  shipping_platform_discount_cents bigint,
  order_source text,
  provided_session_key text,
  creator_handle text,
  buyer_hash text check (buyer_hash ~ '^[0-9a-f]{64}$'),
  country_code text,
  region text,
  payment_method text,
  package_id text,
  source_updated_at timestamptz,
  primary key (workspace_id, channel, order_id, listing_key),
  foreign key (workspace_id, import_id) references public.imports (workspace_id, id) on delete cascade,
  foreign key (workspace_id, listing_id) references public.listings (workspace_id, id) on delete set null (listing_id)
);
create index order_lines_created_idx on public.order_lines (workspace_id, channel, created_at);
select lm.tenant_table('public.order_lines', 'select, insert, update, delete', 'select, insert, update, delete');

create table public.settlement_lines (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel text not null,
  line_key text not null,
  import_id uuid,
  statement_id text,
  type text,
  order_id text,
  listing_key text,
  settled_at timestamptz,
  order_created_date date,
  qty integer,
  total_settlement_cents bigint not null,
  customer_payment_cents bigint not null default 0,
  platform_support_cents bigint not null default 0,
  refund_cents bigint not null default 0,
  commission_cents bigint not null default 0,
  payment_fee_cents bigint not null default 0,
  shipping_cents bigint not null default 0,
  fee_tax_cents bigint not null default 0,
  promotion_cents bigint not null default 0,
  other_cents bigint not null default 0,
  raw jsonb not null default '{}'::jsonb,
  primary key (workspace_id, channel, line_key),
  foreign key (workspace_id, import_id) references public.imports (workspace_id, id) on delete cascade
);
create index settlement_lines_settled_idx on public.settlement_lines (workspace_id, channel, settled_at);
select lm.tenant_table('public.settlement_lines', 'select, insert, update, delete', 'select, insert, update, delete');

create table public.payouts (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel text not null,
  payout_id text not null,
  initiated_on date,
  completed_on date,
  status text,
  amount_cents bigint not null,
  primary key (workspace_id, channel, payout_id)
);
select lm.tenant_table('public.payouts', 'select, insert, update, delete', 'select, insert, update');

create table public.live_sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel text not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  live_day date not null,
  label text,
  host text,
  note text,
  source text not null check (source in ('detected', 'provided', 'manual')),
  provided_session_key text,
  locked boolean not null default false,
  check (ends_at is null or ends_at >= starts_at)
);
create index live_sessions_starts_idx on public.live_sessions (workspace_id, channel, starts_at);
select lm.tenant_table('public.live_sessions', 'select, insert, update, delete', 'select, insert, update, delete');

create table public.ads_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel text not null,
  platform text not null,
  entered_on date not null,
  cumulative_total_cents bigint not null check (cumulative_total_cents >= 0)
);
select lm.tenant_table('public.ads_entries', 'select, insert, update, delete', 'select');

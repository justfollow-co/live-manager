-- Ouverture : schéma présent dès le départ, écrans plus tard (docs/04 §6 et §7).

create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null,
  key_hash text not null unique,      -- la clé n'est montrée qu'une fois, seule son empreinte est gardée
  scopes text[] not null default '{}',
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
select lm.tenant_table('public.api_keys', 'select, insert, update, delete', 'select');

-- Le secret de signature est chiffré comme les clés des plateformes : lm_app l'écrit sans pouvoir le relire.
create table public.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  url text not null check (url ~ '^https://'),
  secret_ciphertext bytea not null,
  secret_key_id text not null,
  events text[] not null default '{}',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (workspace_id, id)
);
select lm.tenant_table('public.webhook_endpoints', 'insert, update, delete', 'select, update');
grant select (id, workspace_id, url, secret_key_id, events, enabled, created_at)
  on public.webhook_endpoints to lm_app;

create table public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  endpoint_id uuid not null,
  event text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'delivered', 'failed')),
  attempts integer not null default 0,
  last_attempt_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, endpoint_id) references public.webhook_endpoints (workspace_id, id) on delete cascade
);
select lm.tenant_table('public.webhook_deliveries', 'select', 'select, insert, update');

create table public.connector_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null,
  config jsonb not null default '{}'::jsonb,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  unique (workspace_id, id)
);
select lm.tenant_table('public.connector_links', 'select, insert, update, delete', 'select, update');

create table public.external_mappings (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  variant_id uuid not null,
  connector_link_id uuid not null,
  external_id text not null,
  primary key (workspace_id, connector_link_id, external_id),
  foreign key (workspace_id, variant_id) references public.article_variants (workspace_id, id) on delete cascade,
  foreign key (workspace_id, connector_link_id) references public.connector_links (workspace_id, id) on delete cascade
);
select lm.tenant_table('public.external_mappings', 'select, insert, update, delete', 'select, insert, update');

-- Journal : on écrit, on lit, on ne réécrit jamais.
create table public.audit_log (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  actor text not null,
  action text not null,
  target text,
  at timestamptz not null default now()
);
select lm.tenant_table('public.audit_log', 'select, insert', 'select, insert');

create table public.subscriptions (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  stripe_customer_id text,
  plan text,
  status text,
  current_period_end timestamptz
);
select lm.tenant_table('public.subscriptions', 'select', 'select, insert, update');

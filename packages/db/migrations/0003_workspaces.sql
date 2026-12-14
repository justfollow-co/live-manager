-- Boutiques, membres, secrets, canaux (docs/04 §6) et politiques communes.

-- Profil : une ligne par personne, visible par elle seule. L'e-mail reste dans auth."user".
create table public.profiles (
  id uuid primary key references auth."user" (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth."user" (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  timezone text not null,
  currency text not null default 'EUR' check (currency = 'EUR'), -- v1 : euros seulement (docs/01 §9)
  vat_registered boolean,                                         -- nul tant que le démarrage n'a pas répondu
  vat_rate_bp integer not null default 2000 check (vat_rate_bp between 0 and 10000), -- 2000 = 20 %
  purchase_prices_include_vat boolean,                            -- nul tant que le démarrage n'a pas répondu
  packaging_cost_cents bigint not null default 0 check (packaging_cost_cents >= 0),
  host_hourly_cost_cents bigint not null default 0 check (host_hourly_cost_cents >= 0),
  fixed_monthly_costs_cents bigint not null default 0 check (fixed_monthly_costs_cents >= 0),
  returns_back_to_stock boolean not null default true,            -- docs/03 §6.4 : activé par défaut
  data_version bigint not null default 0,
  onboarding_step text not null default 'channels'
    check (onboarding_step in ('channels', 'vat', 'done')),       -- la boutique existe : il reste canaux puis TVA
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth."user" (id) on delete cascade,
  role text not null check (role in ('owner')), -- d'autres rôles viendront avec les membres (docs/01 §9)
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on public.workspace_members (user_id);

-- Boutiques dont l'utilisateur déclaré est membre. security definer : lit workspace_members sans repasser par
-- ses propres politiques. Sans utilisateur déclaré, l'ensemble est vide.
create function lm.my_workspace_ids() returns setof uuid
  language sql stable security definer
  set search_path = ''
  as $$ select m.workspace_id from public.workspace_members m where m.user_id = lm.current_user_id() $$;
grant execute on function lm.my_workspace_ids() to lm_app;

-- Politiques communes d'une table de données : lm_app voit les boutiques dont l'utilisateur déclaré est membre,
-- lm_worker la seule boutique déclarée. Utilisé par les migrations seulement.
create function lm.tenant_table(t regclass, app_privileges text, worker_privileges text) returns void
  language plpgsql
  as $$
begin
  execute format('alter table %s enable row level security', t);
  execute format(
    'create policy app_tenant on %s to lm_app '
    'using (workspace_id in (select lm.my_workspace_ids())) '
    'with check (workspace_id in (select lm.my_workspace_ids()))', t);
  execute format(
    'create policy worker_tenant on %s to lm_worker '
    'using (workspace_id = lm.current_workspace_id()) '
    'with check (workspace_id = lm.current_workspace_id())', t);
  if app_privileges <> '' then
    execute format('grant %s on %s to lm_app', app_privileges, t);
  end if;
  if worker_privileges <> '' then
    execute format('grant %s on %s to lm_worker', worker_privileges, t);
  end if;
end
$$;

-- profiles : protégé par id = utilisateur déclaré ; créé par lm.create_workspace.
alter table public.profiles enable row level security;
create policy app_self on public.profiles to lm_app using (id = lm.current_user_id());
grant select on public.profiles to lm_app;

-- workspaces : la clé de boutique est id. Création par lm.create_workspace seulement, pas de suppression ici
-- (suppression du compte : étape 8). Le propriétaire et la version des données ne sont pas modifiables par lm_app.
alter table public.workspaces enable row level security;
create policy app_tenant on public.workspaces to lm_app
  using (id in (select lm.my_workspace_ids()))
  with check (id in (select lm.my_workspace_ids()));
create policy worker_tenant on public.workspaces to lm_worker
  using (id = lm.current_workspace_id())
  with check (id = lm.current_workspace_id());
grant select on public.workspaces to lm_app, lm_worker;
grant update (name, timezone, vat_registered, vat_rate_bp, purchase_prices_include_vat, packaging_cost_cents,
  host_hourly_cost_cents, fixed_monthly_costs_cents, returns_back_to_stock, onboarding_step)
  on public.workspaces to lm_app;
grant update (data_version) on public.workspaces to lm_worker;

-- workspace_members : lecture seule pour l'application. Personne ne s'ajoute ni ne change son rôle par une
-- requête : le premier membre naît avec la boutique (lm.create_workspace).
select lm.tenant_table('public.workspace_members', 'select', 'select');

-- Secret de pseudonymisation des acheteuses (docs/04 §5), chiffré par l'application (AES-256-GCM, docs/04 §8).
create table public.workspace_secrets (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  buyer_hash_secret_ciphertext bytea not null,
  key_id text not null,
  created_at timestamptz not null default now()
);
select lm.tenant_table('public.workspace_secrets', 'select', 'select');
grant update (buyer_hash_secret_ciphertext, key_id) on public.workspace_secrets to lm_worker; -- rotation de clé

-- Canaux de la boutique. La base ne connaît aucun nom de canal (CLAUDE.md, règle 9) : la couche de service
-- vérifie l'identifiant dans le registre des adaptateurs.
create table public.sales_channels (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  channel text not null check (channel ~ '^[a-z][a-z0-9_]{1,31}$'),
  enabled boolean not null default true,
  display_name text,
  manual_fee_rate_bp integer check (manual_fee_rate_bp between 0 and 10000), -- docs/03 §12.8 ; jamais prérempli
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  primary key (workspace_id, channel)
);
select lm.tenant_table('public.sales_channels', 'select, insert, update, delete', 'select');

-- Création d'une boutique et de son premier membre, en une seule opération (v1 : une boutique par compte).
create function lm.create_workspace(
  p_name text,
  p_timezone text,
  p_buyer_hash_secret_ciphertext bytea,
  p_key_id text
) returns uuid
  language plpgsql security definer
  set search_path = ''
  as $$
declare
  v_user uuid := lm.current_user_id();
  v_id uuid;
begin
  if v_user is null then
    raise exception 'no_actor' using errcode = '42501';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'invalid_timezone' using errcode = '22023';
  end if;
  -- Deux demandes simultanées du même compte : la seconde attend la première, puis voit sa boutique.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('create_workspace:' || v_user::text, 0));
  if exists (select 1 from public.workspace_members m where m.user_id = v_user) then
    raise exception 'workspace_exists' using errcode = '23505';
  end if;
  insert into public.profiles (id) values (v_user) on conflict do nothing;
  insert into public.workspaces (owner_id, name, timezone)
    values (v_user, pg_catalog.btrim(p_name), p_timezone)
    returning id into v_id;
  insert into public.workspace_members (workspace_id, user_id, role) values (v_id, v_user, 'owner');
  insert into public.workspace_secrets (workspace_id, buyer_hash_secret_ciphertext, key_id)
    values (v_id, p_buyer_hash_secret_ciphertext, p_key_id);
  return v_id;
end
$$;
grant execute on function lm.create_workspace(text, text, bytea, text) to lm_app;

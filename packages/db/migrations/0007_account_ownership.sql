-- Adresse non confirmée et boutique créée par quelqu'un d'autre (décision A du 14/12/2026).

-- Marque posée par la couche des comptes quand « mot de passe oublié » réussit sur une adresse qui n'avait jamais
-- été confirmée : la première connexion demande alors à qui est la boutique, si elle contient des données.
-- Champ de Better Auth (user.additionalFields, non modifiable par le navigateur).
alter table auth."user" add column "workspaceReviewRequired" boolean not null default false;

-- Adresse de l'utilisateur déclaré confirmée ? security definer : lm_app ne lit jamais auth."user" lui-même.
create function lm.current_user_email_verified() returns boolean
  language sql stable security definer
  set search_path = ''
  as $$
    select coalesce(
      (select u."emailVerified" from auth."user" u where u.id = lm.current_user_id()),
      false)
  $$;
grant execute on function lm.current_user_email_verified() to lm_app;

-- Actions sensibles réservées à une adresse confirmée (docs/04 §8), vérifiées aussi par la base : une politique
-- restrictive s'ajoute (ET) à celle de la boutique. Un inconnu qui a créé un compte avec l'adresse d'une autre
-- ne peut jamais y attacher une clé de plateforme ni créer de clé d'API.
create policy app_verified_email on public.channel_connections as restrictive for insert to lm_app
  with check (lm.current_user_email_verified());
create policy app_verified_email_update on public.channel_connections as restrictive for update to lm_app
  using (true) with check (lm.current_user_email_verified());
create policy app_verified_email on public.api_keys as restrictive for insert to lm_app
  with check (lm.current_user_email_verified());
create policy app_verified_email_update on public.api_keys as restrictive for update to lm_app
  using (true) with check (lm.current_user_email_verified());

-- « Je repars de zéro » : supprime la boutique de l'utilisateur déclaré et tout ce qu'elle contient (toutes les
-- clés étrangères vers workspaces sont en cascade ; le test le vérifie sur chaque table). La boutique vide naît
-- ensuite à la première question du démarrage, par lm.create_workspace, comme pour un compte neuf.
-- Seul le propriétaire peut le faire.
create function lm.restart_workspace(p_workspace_id uuid) returns void
  language plpgsql security definer
  set search_path = ''
  as $$
declare
  v_user uuid := lm.current_user_id();
begin
  if v_user is null then
    raise exception 'no_actor' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('create_workspace:' || v_user::text, 0));
  if not exists (
    select 1 from public.workspace_members m
    where m.workspace_id = p_workspace_id and m.user_id = v_user and m.role = 'owner'
  ) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  delete from public.workspaces where id = p_workspace_id;
end
$$;
grant execute on function lm.restart_workspace(uuid) to lm_app;

-- L'identifiant de la boutique est choisi par l'application (uuid aléatoire) : il sert de données associées au
-- chiffrement du secret de pseudonymisation (docs/04 §8), qui doit donc être chiffré avant la création.
drop function lm.create_workspace(text, text, bytea, text);
create function lm.create_workspace(
  p_workspace_id uuid,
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
  insert into public.workspaces (id, owner_id, name, timezone)
    values (p_workspace_id, v_user, pg_catalog.btrim(p_name), p_timezone);
  insert into public.workspace_members (workspace_id, user_id, role) values (p_workspace_id, v_user, 'owner');
  insert into public.workspace_secrets (workspace_id, buyer_hash_secret_ciphertext, key_id)
    values (p_workspace_id, p_buyer_hash_secret_ciphertext, p_key_id);
  return p_workspace_id;
end
$$;
grant execute on function lm.create_workspace(uuid, text, text, bytea, text) to lm_app;

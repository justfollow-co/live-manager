-- Exploitation (docs/04 §3 bis et §8) : battement du worker, état de santé, tâches planifiées du système, purge
-- des lignes expirées. Rien ici n'appartient à une boutique : la table du battement vit dans le schéma interne lm,
-- comme le registre des migrations, et n'est accessible que par les fonctions ci-dessous (aucun droit direct).

create table lm.worker_beats (
  worker text primary key check (length(worker) between 1 and 200),
  beat_at timestamptz not null default now()
);
-- RLS sans politique : aucun rôle autre que le propriétaire (les fonctions ci-dessous) n'y lit ni n'écrit.
alter table lm.worker_beats enable row level security;

-- Le worker signale qu'il est vivant (toutes les 30 secondes). Les battements de plus d'un jour sont oubliés.
create function lm.worker_beat(p_worker text) returns void
  language sql security definer
  set search_path = ''
  as $$
  delete from lm.worker_beats where beat_at < pg_catalog.now() - interval '1 day';
  insert into lm.worker_beats (worker, beat_at) values (p_worker, pg_catalog.now())
  on conflict (worker) do update set beat_at = excluded.beat_at;
$$;

-- Pour la route de santé : dernier battement (tous workers confondus) et dernière migration appliquée.
-- Aucun nom de worker, aucun détail : deux valeurs.
create function lm.health() returns table (last_beat timestamptz, migration integer)
  language sql stable security definer
  set search_path = ''
  as $$
  select (select max(beat_at) from lm.worker_beats),
         (select max(version) from lm.schema_migrations)
$$;

-- Dépose une tâche du système une seule fois par clé, quel que soit son état (la clé porte la période, par
-- exemple « system.purge:2026-12-14 ») : une tâche déjà faite aujourd'hui n'est pas redéposée.
create function lm.schedule_system_job(p_kind text, p_key text, p_run_at timestamptz) returns boolean
  language sql security definer
  set search_path = ''
  as $$
  with ins as (
    insert into public.jobs (workspace_id, kind, dedupe_key, run_at)
    select null, p_kind, p_key, p_run_at
     where not exists (select 1 from public.jobs where dedupe_key = p_key)
    on conflict (dedupe_key) where dedupe_key is not null and status in ('queued', 'running') do nothing
    returning 1)
  select exists (select 1 from ins)
$$;

-- Purge quotidienne : sessions, codes et liens expirés, compteurs de débit périmés (la plus longue fenêtre est de
-- 15 minutes ; on garde un jour), tâches terminées depuis plus de 30 jours. Renvoie des nombres de lignes, rien
-- d'autre.
create function lm.purge_expired() returns table (
  sessions integer, verifications integer, reset_links integer, rate_limits integer, jobs integer)
  language plpgsql security definer
  set search_path = ''
  as $$
declare
  n_sessions integer;
  n_verifications integer;
  n_links integer;
  n_limits integer;
  n_jobs integer;
begin
  delete from auth."session" where "expiresAt" < pg_catalog.now();
  get diagnostics n_sessions = row_count;
  delete from auth."verification" where "expiresAt" < pg_catalog.now();
  get diagnostics n_verifications = row_count;
  delete from auth.reset_link where expires_at < pg_catalog.now();
  get diagnostics n_links = row_count;
  delete from auth."rateLimit"
   where "lastRequest" < (extract(epoch from pg_catalog.now() - interval '1 day') * 1000)::bigint;
  get diagnostics n_limits = row_count;
  delete from public.jobs
   where status in ('done', 'failed') and finished_at < pg_catalog.now() - interval '30 days';
  get diagnostics n_jobs = row_count;
  return query select n_sessions, n_verifications, n_links, n_limits, n_jobs;
end
$$;

grant execute on function lm.worker_beat(text) to lm_worker;
grant execute on function lm.schedule_system_job(text, text, timestamptz) to lm_worker;
grant execute on function lm.purge_expired() to lm_worker;
grant execute on function lm.health() to lm_app, lm_worker;

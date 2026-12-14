-- File des tâches de fond (docs/04 §3 bis). L'application dépose, le worker prend par
-- FOR UPDATE SKIP LOCKED sous un bail. Une tâche dont le bail expire (worker arrêté, serveur redémarré) revient
-- dans la file ; l'ancien preneur ne peut plus la terminer : une tâche n'est jamais terminée deux fois.

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces (id) on delete cascade, -- nul : tâche du système (purge…)
  kind text not null check (kind ~ '^[a-z][a-z0-9_.]{1,63}$'),
  payload jsonb not null default '{}'::jsonb,
  dedupe_key text,
  run_at timestamptz not null default now(),
  attempts integer not null default 0,
  max_attempts integer not null default 5 check (max_attempts between 1 and 50),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  locked_by text,
  locked_at timestamptz,
  lease_until timestamptz,
  finished_at timestamptz,
  last_error_code text,
  created_at timestamptz not null default now()
);
-- Une même tâche logique (par exemple « synchroniser telle connexion ») n'est jamais deux fois en attente ou en cours.
create unique index jobs_dedupe_active on public.jobs (dedupe_key)
  where dedupe_key is not null and status in ('queued', 'running');
create index jobs_ready on public.jobs (run_at) where status = 'queued';
create index jobs_leases on public.jobs (lease_until) where status = 'running';

select lm.tenant_table('public.jobs', 'select', 'select');
grant insert (workspace_id, kind, payload, dedupe_key, run_at, max_attempts) on public.jobs to lm_app;

-- Prendre la prochaine tâche prête. Les baux expirés sont d'abord remis dans la file (ou marqués en échec s'ils
-- ont épuisé leurs essais). Renvoie au plus une ligne.
create function lm.claim_job(p_worker text, p_lease interval) returns setof public.jobs
  language plpgsql security definer
  set search_path = ''
  as $$
begin
  update public.jobs j
     set status = case when j.attempts >= j.max_attempts then 'failed' else 'queued' end,
         finished_at = case when j.attempts >= j.max_attempts then pg_catalog.now() else null end,
         last_error_code = 'lease_expired',
         locked_by = null, locked_at = null, lease_until = null
   where j.status = 'running' and j.lease_until < pg_catalog.now();

  return query
  update public.jobs j
     set status = 'running',
         attempts = j.attempts + 1,
         locked_by = p_worker,
         locked_at = pg_catalog.now(),
         lease_until = pg_catalog.now() + p_lease
    from (
      select q.id from public.jobs q
       where q.status = 'queued' and q.run_at <= pg_catalog.now()
       order by q.run_at, q.created_at
       limit 1
       for update skip locked
    ) next
   where j.id = next.id
  returning j.*;
end
$$;

-- Prolonger son bail pendant un long travail. Faux si la tâche n'est plus à ce worker.
create function lm.extend_job(p_id uuid, p_worker text, p_lease interval) returns boolean
  language sql security definer
  set search_path = ''
  as $$
  with u as (
    update public.jobs set lease_until = pg_catalog.now() + p_lease
     where id = p_id and status = 'running' and locked_by = p_worker and lease_until >= pg_catalog.now()
    returning 1)
  select exists (select 1 from u)
$$;

-- Terminer. Faux (et rien ne change) si le bail a été perdu : le travail est alors refait par le nouveau preneur,
-- c'est pourquoi chaque tâche écrit par upsert et reste rejouable sans doublon.
create function lm.complete_job(p_id uuid, p_worker text) returns boolean
  language sql security definer
  set search_path = ''
  as $$
  with u as (
    update public.jobs
       set status = 'done', finished_at = pg_catalog.now(), locked_by = null, locked_at = null, lease_until = null
     where id = p_id and status = 'running' and locked_by = p_worker and lease_until >= pg_catalog.now()
    returning 1)
  select exists (select 1 from u)
$$;

-- Échec : nouvel essai après p_retry_in, ou échec définitif quand les essais sont épuisés.
create function lm.fail_job(p_id uuid, p_worker text, p_error_code text, p_retry_in interval) returns boolean
  language sql security definer
  set search_path = ''
  as $$
  with u as (
    update public.jobs
       set status = case when attempts >= max_attempts then 'failed' else 'queued' end,
           run_at = pg_catalog.now() + p_retry_in,
           finished_at = case when attempts >= max_attempts then pg_catalog.now() else null end,
           last_error_code = p_error_code,
           locked_by = null, locked_at = null, lease_until = null
     where id = p_id and status = 'running' and locked_by = p_worker
    returning 1)
  select exists (select 1 from u)
$$;

-- Tâches du système (sans boutique), déposées par le planificateur du worker.
create function lm.enqueue_system_job(p_kind text, p_dedupe_key text, p_run_at timestamptz) returns void
  language sql security definer
  set search_path = ''
  as $$
  insert into public.jobs (workspace_id, kind, dedupe_key, run_at)
  values (null, p_kind, p_dedupe_key, p_run_at)
  on conflict (dedupe_key) where dedupe_key is not null and status in ('queued', 'running') do nothing
$$;

grant execute on function lm.claim_job(text, interval) to lm_worker;
grant execute on function lm.extend_job(uuid, text, interval) to lm_worker;
grant execute on function lm.complete_job(uuid, text) to lm_worker;
grant execute on function lm.fail_job(uuid, text, text, interval) to lm_worker;
grant execute on function lm.enqueue_system_job(text, text, timestamptz) to lm_worker;

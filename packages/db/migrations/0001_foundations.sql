-- Fondations : schémas, droits par défaut, acteur déclaré par transaction (docs/04 §6, « Rôles et isolation »).
-- Exécuté par lm_owner. Les rôles lm_owner, lm_auth, lm_app et lm_worker sont créés avant, par l'amorçage
-- (packages/db/src/roles.ts), qui seul a besoin d'un compte administrateur.

-- Personne ne reçoit de droit par défaut : chaque table donne explicitement les siens.
alter default privileges for role lm_owner revoke all on tables from public;
alter default privileges for role lm_owner revoke all on sequences from public;
alter default privileges for role lm_owner revoke execute on functions from public;

revoke all on schema public from public;
grant usage on schema public to lm_app, lm_worker;

-- lm : fonctions d'aide et registre des migrations (créé par le migrateur).
revoke all on schema lm from public;
grant usage on schema lm to lm_app, lm_worker;

-- auth : tables de la bibliothèque de comptes (0002), lisibles par lm_auth seulement.
create schema auth;
revoke all on schema auth from public;
grant usage on schema auth to lm_auth;

-- L'acteur de la transaction en cours. Vide ou absent = aucun acteur = aucune ligne visible.
create function lm.current_user_id() returns uuid
  language sql stable
  as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create function lm.current_workspace_id() returns uuid
  language sql stable
  as $$ select nullif(current_setting('app.workspace_id', true), '')::uuid $$;

grant execute on function lm.current_user_id() to lm_app, lm_worker;
grant execute on function lm.current_workspace_id() to lm_app, lm_worker;

#!/bin/sh
# Test de restauration (docs/08 ; docs/05, étape 4) : sur une pile lancée (docker compose --profile app up -d),
#  1. ajoute un compte et sa boutique, arrête l'application et le worker (plus aucune écriture) ;
#  2. sauvegarde (dépôt local, puis copie hors du serveur) ;
#  3. restaure dans un Postgres neuf (rôles créés par migrate --roles-only, puis la sauvegarde, puis les
#     migrations) ;
#  4. compare chaque table, ligne à ligne, entre la base d'origine et la base restaurée ; vérifie que les rôles
#     de l'application s'y connectent et que la RLS y tient toujours ;
#  5. recommence depuis la copie hors du serveur.
# Autre projet ou autre fichier de variables : PROJECT=essai ENV_FILE=essai.env ops/restore-test.sh
set -eu
ENV_FILE=${ENV_FILE:-.env}
COMPOSE="docker compose --env-file $ENV_FILE${PROJECT:+ -p $PROJECT}"
DC="$COMPOSE --profile app --profile restore-test"

step() { printf '\n== %s\n' "$1"; }

psql_in() { # psql_in <service> <sql> : en administrateur, sortie brute
  $DC exec -T "$1" psql -U postgres -d live_manager -v ON_ERROR_STOP=1 -tAq -c "$2"
}

# Empreinte de chaque table des schémas public, auth et lm : nombre de lignes et md5 des lignes triées.
FINGERPRINT="select string_agg(format(
  'select %L || '' '' || count(*) || '' '' || md5(coalesce(string_agg(x::text, ''|'' order by x::text), '''')) from %I.%I x',
  schemaname || '.' || tablename, schemaname, tablename), ' union all ' order by schemaname, tablename)
  from pg_tables where schemaname in ('public', 'auth', 'lm')"

fingerprint() { # fingerprint <service>
  query=$(psql_in "$1" "$FINGERPRINT")
  psql_in "$1" "$query" | sort
}

step "1. Données d'essai, puis plus aucune écriture"
user=$(psql_in db "insert into auth.\"user\" (name, email, \"emailVerified\")
  values ('', 'restauration-' || gen_random_uuid() || '@exemple.test', true) returning id")
psql_in db "begin; set local role lm_app; select set_config('app.user_id', '$user', true);
  select lm.create_workspace(gen_random_uuid(), 'Boutique restaurée', 'Europe/Paris',
    decode(repeat('ab', 44), 'hex'), 'k1'); commit;" > /dev/null
$DC stop app worker caddy
before=$(fingerprint db)
echo "$before" | grep -q '^public.workspaces [1-9]' || { echo "Aucune boutique à sauvegarder." >&2; exit 1; }

step "2. Sauvegarde"
$DC run --rm backup backup

restore_into_fresh_db() { # restore_into_fresh_db [--from offsite]
  $DC rm -fsv db-restore > /dev/null 2>&1 || true
  $DC up -d --wait db-restore
  LM_DB_HOST=db-restore $DC run --rm migrate node dist/migrate.mjs --roles-only
  LM_DB_HOST=db-restore $DC run --rm backup restore "$@"
  LM_DB_HOST=db-restore $DC run --rm migrate
  after=$(fingerprint db-restore)
  if [ "$before" != "$after" ]; then
    echo "La base restaurée diffère de l'originale :" >&2
    work=$(mktemp -d)
    echo "$before" > "$work/avant.txt"
    echo "$after" > "$work/apres.txt"
    diff "$work/avant.txt" "$work/apres.txt" >&2 || true
    rm -rf "$work"
    exit 1
  fi
  echo "Identique, table par table ($(echo "$after" | wc -l) tables)."

  # Les rôles de l'application se connectent avec leurs mots de passe (ceux de .env) ; sans acteur, rien n'est lu.
  # Mot de passe lu dans le fichier de variables, passé par l'environnement : jamais affiché.
  rows=$(PGPASSWORD=$(sed -n 's/^LM_APP_PASSWORD=//p' "$ENV_FILE") $DC exec -T -e PGPASSWORD db-restore \
    psql -h 127.0.0.1 -U lm_app -d live_manager -tAq -c 'select count(*) from workspaces' 2>/dev/null ||
    echo "erreur")
  [ "$rows" = "0" ] || { echo "lm_app : attendu 0 ligne sans acteur, obtenu « $rows »." >&2; exit 1; }
  echo "lm_app se connecte ; sans acteur, aucune boutique visible (RLS)."
}

step "3. Restauration dans un Postgres neuf (dépôt local)"
restore_into_fresh_db

step "4. Une base qui contient des tables est refusée"
if LM_DB_HOST=db-restore $DC run --rm backup restore > /dev/null 2>&1; then
  echo "Restauration par-dessus des données acceptée : interdit." >&2
  exit 1
fi
echo "Refusée."

step "5. Restauration depuis la copie hors du serveur"
restore_into_fresh_db --from offsite

$DC rm -fsv db-restore > /dev/null
$DC up -d app worker caddy
step "Restauration vérifiée."

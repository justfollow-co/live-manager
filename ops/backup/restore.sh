#!/bin/sh
# shellcheck shell=busybox
# Restaure un instantané dans la base visée par PGHOST/PGDATABASE (docs/08, « Restaurer »).
#   restore [--from offsite] [instantané, par défaut latest]
# La base doit être neuve : rôles créés (migrate --roles-only), aucune table. Une base qui contient déjà des tables
# est refusée : on ne restaure jamais par-dessus des données.
set -eu
set -o pipefail
: "${RESTIC_PASSWORD:?RESTIC_PASSWORD manquant}"

REPO=/backups/restic
if [ "${1:-}" = "--from" ]; then
  [ "${2:-}" = "offsite" ] || { echo "Usage : restore [--from offsite] [instantané]" >&2; exit 2; }
  REPO="${RESTIC_OFFSITE_REPOSITORY:?RESTIC_OFFSITE_REPOSITORY manquant}"
  shift 2
fi
SNAPSHOT="${1:-latest}"

tables=$(psql --no-password -tAq -c \
  "select count(*) from pg_tables where schemaname in ('public', 'auth', 'lm')")
if [ "$tables" != "0" ]; then
  echo "La base $PGDATABASE sur $PGHOST contient déjà $tables tables : restauration refusée." >&2
  exit 1
fi

echo "Restauration de l'instantané $SNAPSHOT dans $PGDATABASE sur $PGHOST…"
restic -r "$REPO" dump --host live-manager "$SNAPSHOT" /live_manager.sql |
  psql --no-password -q -v ON_ERROR_STOP=1 --single-transaction > /dev/null
echo "Restauration faite. Lance ensuite les migrations (docker compose run --rm migrate)."

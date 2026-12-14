#!/bin/sh
# shellcheck shell=busybox
# Sauvegarde de la base (docs/08, « Sauvegardes ») :
# 1. pg_dump complet, chiffré par restic dans le dépôt local (/backups/restic) — rien n'est écrit en clair ;
# 2. 14 jours gardés, vérification du dépôt ;
# 3. copie dans le dépôt hors du serveur (RESTIC_OFFSITE_REPOSITORY : Scaleway, région Paris) ;
# 4. signal à la surveillance extérieure (BACKUP_PING_URL, facultatif ; « /fail » en cas d'échec).
# Connexion à la base par PGHOST, PGUSER, PGPASSWORD, PGDATABASE. Les clés de chiffrement des secrets
# (ENCRYPTION_KEYS) ne sont jamais ici : elles ne sont pas dans la base, donc pas dans la sauvegarde.
set -eu
set -o pipefail

LOCAL=/backups/restic
KEEP_DAYS=14
: "${RESTIC_PASSWORD:?RESTIC_PASSWORD manquant}"

ping() {
  [ -n "${BACKUP_PING_URL:-}" ] || return 0
  wget -q -T 10 -O /dev/null "$BACKUP_PING_URL$1" || echo "Signal de surveillance non envoyé." >&2
}

failed() {
  echo "Sauvegarde : ÉCHEC." >&2
  ping /fail
}
# shellcheck disable=SC2154 # status est affecté dans le piège lui-même
trap 'status=$?; [ "$status" -eq 0 ] || failed' EXIT

repo_ready() { restic -r "$1" cat config > /dev/null 2>&1; }

echo "Sauvegarde : début ($(date '+%Y-%m-%d %H:%M %Z'))."
repo_ready "$LOCAL" || restic -r "$LOCAL" init

# --stdin-from-command : si pg_dump échoue, aucun instantané n'est enregistré.
restic -r "$LOCAL" backup --quiet --host live-manager --tag base \
  --stdin-filename live_manager.sql --stdin-from-command -- \
  pg_dump --no-password --format=plain --quote-all-identifiers
restic -r "$LOCAL" forget --quiet --host live-manager --keep-daily "$KEEP_DAYS" --prune
restic -r "$LOCAL" check --quiet

if [ -n "${RESTIC_OFFSITE_REPOSITORY:-}" ]; then
  export RESTIC_FROM_PASSWORD="$RESTIC_PASSWORD"
  repo_ready "$RESTIC_OFFSITE_REPOSITORY" ||
    restic -r "$RESTIC_OFFSITE_REPOSITORY" init --from-repo "$LOCAL" --copy-chunker-params
  restic -r "$RESTIC_OFFSITE_REPOSITORY" copy --quiet --from-repo "$LOCAL"
  restic -r "$RESTIC_OFFSITE_REPOSITORY" forget --quiet --host live-manager --keep-daily "$KEEP_DAYS" --prune
  echo "Copie hors du serveur : faite."
elif [ "${BACKUP_OFFSITE:-}" = "disabled" ]; then
  echo "Copie hors du serveur : désactivée (BACKUP_OFFSITE=disabled)." >&2
else
  echo "RESTIC_OFFSITE_REPOSITORY manquant : pas de copie hors du serveur." >&2
  exit 1
fi

restic -r "$LOCAL" snapshots --compact --latest 1
ping ""
echo "Sauvegarde : faite."

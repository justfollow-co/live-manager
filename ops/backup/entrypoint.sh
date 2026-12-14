#!/bin/sh
# shellcheck shell=busybox
# Sans argument : planifie la sauvegarde chaque nuit (BACKUP_SCHEDULE, heure de Paris) et attend.
# Sinon : backup | restore [...] | snapshots [...], une fois (docker compose run --rm backup <commande>).
set -eu

case "${1:-cron}" in
  cron)
    # crond ne transmet pas l'environnement du conteneur à ses tâches : on le lui laisse dans un fichier lisible par
    # root seulement, effacé à l'arrêt du conteneur.
    umask 077
    export -p > /run/backup.env
    echo "$BACKUP_SCHEDULE . /run/backup.env && /usr/local/bin/backup.sh > /proc/1/fd/1 2>&1" > /etc/crontabs/root
    echo "Sauvegarde planifiée : « $BACKUP_SCHEDULE » ($TZ)."
    exec crond -f -l 8
    ;;
  backup) exec backup.sh ;;
  restore) shift; exec restore.sh "$@" ;;
  snapshots) shift; exec snapshots.sh "$@" ;;
  *)
    echo "Commande inconnue : $1 (cron, backup, restore, snapshots)." >&2
    exit 2
    ;;
esac

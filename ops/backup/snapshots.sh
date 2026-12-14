#!/bin/sh
# shellcheck shell=busybox
# Liste des sauvegardes : snapshots [--from offsite]
set -eu
: "${RESTIC_PASSWORD:?RESTIC_PASSWORD manquant}"
REPO=/backups/restic
if [ "${1:-}" = "--from" ] && [ "${2:-}" = "offsite" ]; then
  REPO="${RESTIC_OFFSITE_REPOSITORY:?RESTIC_OFFSITE_REPOSITORY manquant}"
fi
exec restic -r "$REPO" snapshots --host live-manager --compact

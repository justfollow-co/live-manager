# Sauvegardes (docs/08) : pg_dump de la même version que la base, restic pour chiffrer, dédoublonner et copier hors
# du serveur. Versions épinglées (packages/db/test/version.test.ts : même Postgres que docker-compose.yml).
FROM restic/restic:0.20.0 AS restic

FROM postgres:18.7-alpine3.25
COPY --from=restic /usr/bin/restic /usr/local/bin/restic
COPY entrypoint.sh backup.sh restore.sh snapshots.sh /usr/local/bin/
RUN chmod 0755 /usr/local/bin/entrypoint.sh /usr/local/bin/backup.sh /usr/local/bin/restore.sh \
      /usr/local/bin/snapshots.sh
ENV TZ=Europe/Paris BACKUP_SCHEDULE="30 3 * * *"
ENTRYPOINT ["entrypoint.sh"]
CMD ["cron"]

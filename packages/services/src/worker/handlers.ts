/**
 * Ce que le worker sait faire, par type de tâche. Étape 4 : la purge quotidienne ; la synchronisation des canaux
 * arrive à l'étape 5. Chaque tâche reste rejouable sans doublon : un bail perdu fait refaire le travail.
 */
import type { Pool } from 'pg';
import type { Logger } from '@live-manager/db';
import type { Job } from './queue';

export type JobContext = { pool: Pool; logger: Logger; signal: AbortSignal };
export type JobHandler = (job: Job, context: JobContext) => Promise<void>;

/** Purge des sessions, codes, liens et compteurs expirés, et des tâches terminées depuis 30 jours (0009). */
export const purgeExpired: JobHandler = async (_job, { pool, logger }) => {
  const { rows } = await pool.query<Record<string, number>>('select * from lm.purge_expired()');
  logger.info('worker.purge', rows[0] ?? {});
};

export const SYSTEM_JOBS = { purge: 'system.purge' } as const;

export const defaultHandlers: Record<string, JobHandler> = {
  [SYSTEM_JOBS.purge]: purgeExpired,
};

/** Tâches du système, déposées par le planificateur une fois par période (la clé porte la période). */
export function systemSchedule(now: Date): { kind: string; key: string; runAt: Date }[] {
  const day = now.toISOString().slice(0, 10);
  // Purge chaque jour à 3 h UTC (ou dès le démarrage si l'heure est passée et qu'elle n'a pas eu lieu).
  return [
    {
      kind: SYSTEM_JOBS.purge,
      key: `${SYSTEM_JOBS.purge}:${day}`,
      runAt: new Date(`${day}T03:00:00.000Z`),
    },
  ];
}

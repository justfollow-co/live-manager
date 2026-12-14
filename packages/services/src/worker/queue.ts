/**
 * La file des tâches vue du worker (rôle lm_worker) : uniquement les fonctions de la base (0006, 0009), jamais la
 * table directement. Une tâche n'est terminée que par celui qui tient son bail.
 */
import type { Pool } from 'pg';

export type Job = {
  id: string;
  workspace_id: string | null;
  kind: string;
  payload: unknown;
  attempts: number;
  max_attempts: number;
};

const seconds = (ms: number) => `${Math.max(1, Math.round(ms / 1000))} seconds`;

export function createQueue(pool: Pool, worker: string) {
  const bool = async (text: string, values: unknown[]) =>
    (await pool.query<{ ok: boolean }>(text, values)).rows[0]?.ok === true;
  return {
    worker,
    async claim(leaseMs: number): Promise<Job | null> {
      const { rows } = await pool.query<Job>(
        'select id, workspace_id, kind, payload, attempts, max_attempts from lm.claim_job($1, $2::interval)',
        [worker, seconds(leaseMs)],
      );
      return rows[0] ?? null;
    },
    extend: (id: string, leaseMs: number) =>
      bool('select lm.extend_job($1, $2, $3::interval) as ok', [id, worker, seconds(leaseMs)]),
    complete: (id: string) => bool('select lm.complete_job($1, $2) as ok', [id, worker]),
    fail: (id: string, code: string, retryInMs: number) =>
      bool('select lm.fail_job($1, $2, $3, $4::interval) as ok', [
        id,
        worker,
        code,
        seconds(retryInMs),
      ]),
    async beat(): Promise<void> {
      await pool.query('select lm.worker_beat($1)', [worker]);
    },
    schedule: (kind: string, key: string, runAt: Date) =>
      bool('select lm.schedule_system_job($1, $2, $3) as ok', [kind, key, runAt]),
  };
}

export type Queue = ReturnType<typeof createQueue>;

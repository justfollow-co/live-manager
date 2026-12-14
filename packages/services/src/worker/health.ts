/**
 * État de santé (route `GET /api/health`, docs/04 §8) : base joignable, migrations à jour, worker vivant. La route
 * ne renvoie que « ok » ou « indisponible » ; le détail reste ici, pour le journal du serveur.
 */
import { sql, type Kysely } from 'kysely';
import { LATEST_MIGRATION, type DB } from '@live-manager/db';

/** Un worker qui n'a pas battu depuis deux minutes (il bat toutes les 30 secondes) est considéré arrêté. */
export const WORKER_STALE_MS = 2 * 60_000;

export type HealthReport = {
  ok: boolean;
  database: boolean;
  migrations: boolean;
  worker: boolean;
};

export async function checkHealth(
  db: Kysely<DB>,
  now: Date = new Date(),
  timeoutMs = 3_000,
): Promise<HealthReport> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const query = sql<{
      last_beat: Date | null;
      migration: number | null;
    }>`select * from lm.health()`.execute(db);
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('health timeout')), timeoutMs);
    });
    const row = (await Promise.race([query, timeout])).rows[0];
    const migrations = row?.migration === LATEST_MIGRATION;
    const worker =
      row?.last_beat instanceof Date && now.getTime() - row.last_beat.getTime() < WORKER_STALE_MS;
    return { ok: migrations && worker, database: true, migrations, worker };
  } catch {
    return { ok: false, database: false, migrations: false, worker: false };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Processus des tâches de fond (docs/04 §3 bis), lancé par docker-compose à côté de l'application. Mince : tout le
 * travail est dans `@live-manager/services/worker`. Refuse de démarrer si une variable manque ; s'arrête
 * proprement sur SIGTERM (docker stop) : plus aucune prise, la tâche en cours a 25 secondes pour finir.
 */
import { hostname } from 'node:os';
import { createLogger, createPool } from '@live-manager/db';
import { createWorker, loadWorkerEnv, type WorkerEnv } from '@live-manager/services/worker';

const logger = createLogger();

let env: WorkerEnv;
try {
  env = loadWorkerEnv();
} catch (error) {
  logger.error('startup', error);
  process.exit(1);
}

const pool = createPool(env.DATABASE_WORKER_URL, { max: 4 });
pool.on('error', (error) => logger.error('db.pool', error));

const worker = createWorker({
  pool,
  logger,
  workerId: env.WORKER_ID ?? `${hostname()}:${process.pid}`,
});

let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  logger.info('worker.signal', { signal });
  await worker.stop(25_000);
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  await Promise.race([running, pause(2_000)]);
  await Promise.race([pool.end(), pause(2_000)]);
  logger.info('worker.exit', {});
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

const running = worker.start().catch((error: unknown) => {
  logger.error('worker.crash', error);
  process.exit(1);
});

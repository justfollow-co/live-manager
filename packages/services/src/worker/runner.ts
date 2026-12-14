/**
 * Boucle du worker (docs/04 §3 bis) : prendre une tâche, la faire sous bail (prolongé tant qu'elle dure), la
 * terminer ou la remettre en file avec un recul ; donner un battement toutes les 30 secondes ; déposer les tâches
 * planifiées. À l'arrêt (SIGTERM), plus aucune prise ; la tâche en cours a un délai pour finir, sinon son bail
 * expire et elle reprend ailleurs, sans doublon.
 */
import type { Pool } from 'pg';
import { describeError, type Logger } from '@live-manager/db';
import { defaultHandlers, systemSchedule, type JobHandler } from './handlers';
import { createQueue, type Job } from './queue';

export type WorkerOptions = {
  /** bail d'une tâche ; prolongé au tiers tant qu'elle dure */
  leaseMs: number;
  /** attente quand la file est vide */
  idleMs: number;
  beatMs: number;
  scheduleMs: number;
};

export const DEFAULT_WORKER_OPTIONS: WorkerOptions = {
  leaseMs: 5 * 60_000,
  idleMs: 2_000,
  beatMs: 30_000,
  scheduleMs: 60_000,
};

/** Recul avant un nouvel essai : 30 s, 1 min, 2 min… plafonné à une heure. */
export function retryDelayMs(attempts: number): number {
  return Math.min(30_000 * 2 ** Math.max(0, attempts - 1), 3_600_000);
}

/** Code d'erreur conservé dans la file : court, sans message (un message peut contenir une donnée). */
export function errorCode(error: unknown): string {
  const code = describeError(error).code;
  return code && /^[\w.-]{1,64}$/.test(code) ? code : 'error';
}

export function createWorker(parts: {
  pool: Pool;
  logger: Logger;
  workerId: string;
  handlers?: Record<string, JobHandler>;
  options?: Partial<WorkerOptions>;
  now?: () => Date;
}) {
  const { pool, logger } = parts;
  const handlers = parts.handlers ?? defaultHandlers;
  const options = { ...DEFAULT_WORKER_OPTIONS, ...parts.options };
  const now = parts.now ?? (() => new Date());
  const queue = createQueue(pool, parts.workerId);
  const stopping = new AbortController();
  let current: Promise<void> | null = null;

  async function run(job: Job): Promise<void> {
    const handler = handlers[job.kind];
    if (!handler) {
      // Une tâche qu'aucun worker ne connaît : échec définitif plutôt qu'une boucle d'essais.
      await queue.fail(job.id, 'unknown_kind', options.leaseMs);
      logger.warn('worker.job', { kind: job.kind, outcome: 'unknown_kind' });
      return;
    }
    const lease = setInterval(() => {
      queue.extend(job.id, options.leaseMs).catch((error: unknown) => {
        logger.error('worker.lease', error);
      });
    }, options.leaseMs / 3);
    try {
      await handler(job, { pool, logger, signal: stopping.signal });
      const done = await queue.complete(job.id);
      logger.info('worker.job', { kind: job.kind, outcome: done ? 'done' : 'lease_lost' });
    } catch (error) {
      const code = errorCode(error);
      await queue.fail(job.id, code, retryDelayMs(job.attempts));
      logger.warn('worker.job', { kind: job.kind, outcome: 'failed', code, attempt: job.attempts });
    } finally {
      clearInterval(lease);
    }
  }

  /** Prend et fait une tâche. Vrai si une tâche a été prise. */
  async function tick(): Promise<boolean> {
    if (stopping.signal.aborted) return false;
    const job = await queue.claim(options.leaseMs);
    if (!job) return false;
    current = run(job);
    try {
      await current;
    } finally {
      current = null;
    }
    return true;
  }

  async function schedule(): Promise<void> {
    for (const s of systemSchedule(now())) await queue.schedule(s.kind, s.key, s.runAt);
  }

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      stopping.signal.addEventListener('abort', () => {
        clearTimeout(timer);
        resolve();
      });
    });

  /** Une action périodique qui ne fait jamais tomber le worker : l'erreur est journalisée, la boucle continue. */
  function every(ms: number, context: string, action: () => Promise<void>): () => void {
    const once = () => action().catch((error: unknown) => logger.error(context, error));
    void once();
    const timer = setInterval(() => void once(), ms);
    return () => clearInterval(timer);
  }

  /** Lance la boucle ; la promesse se résout après `stop()`. */
  async function start(): Promise<void> {
    logger.info('worker.start', {});
    const stopBeat = every(options.beatMs, 'worker.beat', () => queue.beat());
    const stopSchedule = every(options.scheduleMs, 'worker.schedule', schedule);
    try {
      while (!stopping.signal.aborted) {
        let worked = false;
        try {
          worked = await tick();
        } catch (error) {
          logger.error('worker.claim', error);
        }
        if (!worked) await sleep(options.idleMs);
      }
    } finally {
      stopBeat();
      stopSchedule();
    }
  }

  /** Plus aucune prise ; attend la tâche en cours au plus `graceMs`. Vrai si elle a fini à temps. */
  async function stop(graceMs = 25_000): Promise<boolean> {
    stopping.abort();
    if (!current) return true;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), graceMs);
    });
    const finished = current.then(
      () => true,
      () => true,
    );
    const result = await Promise.race([finished, timeout]);
    clearTimeout(timer);
    logger.info('worker.stop', { finished: result });
    return result;
  }

  return { tick, schedule, beat: () => queue.beat(), start, stop, queue };
}

export type Worker = ReturnType<typeof createWorker>;

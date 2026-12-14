/**
 * Variables du worker, validées au démarrage (docs/04 §8) : il en manque une, il refuse de démarrer. Le message
 * nomme les variables, jamais leurs valeurs.
 */
import { z } from 'zod';
import { parseEncryptionKeys } from '../crypto';
import { EnvError } from '../env';

const workerEnv = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** connexion du rôle lm_worker (RLS, une boutique à la fois) */
  DATABASE_WORKER_URL: z.url(),
  /** mêmes clés que l'application : la synchronisation (étape 5) déchiffre les clés des plateformes */
  ENCRYPTION_KEYS: z.string().superRefine((value, ctx) => {
    try {
      parseEncryptionKeys(value);
    } catch (error) {
      ctx.addIssue({
        code: 'custom',
        message: (error as Error).message.replace(/^ENCRYPTION_KEYS invalide : /, ''),
      });
    }
  }),
  /** nom du worker dans la file (bail des tâches, battement) ; par défaut machine et processus */
  WORKER_ID: z.string().min(1).max(200).optional(),
});

export type WorkerEnv = z.infer<typeof workerEnv>;

export function loadWorkerEnv(source: Record<string, string | undefined> = process.env): WorkerEnv {
  const present = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ''));
  const parsed = workerEnv.safeParse(present);
  if (parsed.success) return parsed.data;
  const variables = [
    ...new Set(
      parsed.error.issues.map((issue) => {
        const name = String(issue.path[0] ?? '?');
        return issue.code === 'custom' ? `${name} (${issue.message})` : name;
      }),
    ),
  ];
  throw new EnvError(variables);
}

/**
 * Variables d'environnement du serveur, lues une fois au démarrage et validées (docs/04 §8). Il en manque une :
 * le processus refuse de démarrer. Le message nomme les variables en cause, jamais leur valeur.
 */
import { z } from 'zod';
import { parseEncryptionKeys } from './crypto';

const url = z.url();
const boolish = z.enum(['true', 'false']).transform((v) => v === 'true');

const base = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** adresse publique de l'application (origine des requêtes, liens) */
  APP_URL: url,
  /** secret de Better Auth (cookies, empreintes des codes) : 32 caractères au moins */
  BETTER_AUTH_SECRET: z.string().min(32),
  DATABASE_APP_URL: url,
  DATABASE_AUTH_URL: url,
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535),
  /** true : TLS dès la connexion (465) ; false : STARTTLS si le serveur le propose (587, ou Mailpit en local) */
  SMTP_SECURE: boolish.default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  /** expéditeur, par exemple « Live Manager <bonjour@domaine.fr> » */
  SMTP_FROM: z.string().min(3),
  /** clés de chiffrement des secrets : « k1:<32 octets en base64> », la première chiffre (docs/04 §8) */
  ENCRYPTION_KEYS: z.string().superRefine((value, ctx) => {
    try {
      parseEncryptionKeys(value);
    } catch (error) {
      // Le message de parseEncryptionKeys ne contient jamais la valeur.
      ctx.addIssue({
        code: 'custom',
        message: (error as Error).message.replace(/^ENCRYPTION_KEYS invalide : /, ''),
      });
    }
  }),
  /** destinataire des alertes d'exploitation ; obligatoire en production, jamais dans le dépôt */
  ALERT_EMAIL: z.email().optional(),
});

const serverEnv = base.superRefine((env, ctx) => {
  if (env.NODE_ENV !== 'production') return;
  if (!env.ALERT_EMAIL)
    ctx.addIssue({ code: 'custom', path: ['ALERT_EMAIL'], message: 'obligatoire en production' });
  if (!env.APP_URL.startsWith('https://')) {
    ctx.addIssue({
      code: 'custom',
      path: ['APP_URL'],
      message: 'doit commencer par https:// en production',
    });
  }
  if (!env.SMTP_USER || !env.SMTP_PASSWORD) {
    ctx.addIssue({
      code: 'custom',
      path: ['SMTP_USER'],
      message: 'identifiants SMTP obligatoires en production',
    });
  }
});

export type ServerEnv = z.infer<typeof base>;

export class EnvError extends Error {
  constructor(readonly variables: string[]) {
    super(
      `Configuration incomplète : ${variables.join(', ')}. Voir .env.example et docs/08-deploiement.md.`,
    );
    this.name = 'EnvError';
  }
}

export function loadServerEnv(source: Record<string, string | undefined> = process.env): ServerEnv {
  // « NOM= » dans un fichier .env vaut une variable absente.
  const present = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ''));
  const parsed = serverEnv.safeParse(present);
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

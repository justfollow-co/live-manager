/**
 * Seule porte de l'application vers la couche de service (CLAUDE.md, règles 5 et 10). `server-only` fait
 * échouer la compilation si un composant du navigateur importe ce fichier : les secrets du serveur (connexion à
 * la base, clés de chiffrement, SMTP) n'en sortent jamais. ESLint interdit d'importer `@live-manager/services`
 * ailleurs que dans `apps/web/server/`.
 */
import 'server-only';
import {
  createAuthHandler,
  createDeps,
  createSmtpMailer,
  handleApiV1,
  loadServerEnv,
  type Deps,
} from '@live-manager/services';

// Une seule instance par processus, y compris quand Next recharge les modules en développement.
const holder = globalThis as typeof globalThis & { __liveManagerDeps?: Deps };

/** Les dépendances des services ; la configuration est validée au premier appel (refus si incomplète). */
export function deps(): Deps {
  if (!holder.__liveManagerDeps) {
    const env = loadServerEnv();
    holder.__liveManagerDeps = createDeps(env, createSmtpMailer(env));
  }
  return holder.__liveManagerDeps;
}

export const authRoute = (request: Request) => createAuthHandler(deps().auth)(request);

export const apiV1Route = (request: Request) => handleApiV1(deps(), request);

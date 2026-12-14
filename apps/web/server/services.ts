/**
 * Seule porte de l'application vers la couche de service (CLAUDE.md, règles 5 et 10). `server-only` fait
 * échouer la compilation si un composant du navigateur importe ce fichier : les secrets du serveur (connexion à
 * la base, clés de chiffrement, SMTP) n'en sortent jamais. ESLint interdit d'importer `@live-manager/services`
 * ailleurs que dans `apps/web/server/`.
 */
import 'server-only';
import {
  checkHealth,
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

// Santé : au plus une vérification toutes les 5 secondes, quel que soit le nombre d'appels (surveillance extérieure).
let lastHealth: { at: number; ok: boolean } | undefined;

/**
 * `GET /api/health` : 200 « ok » si la base répond, que les migrations sont à jour et que le worker bat ; sinon
 * 503 « unavailable ». Aucun détail dans la réponse ; la cause va au journal du serveur.
 */
export async function healthRoute(): Promise<Response> {
  const now = Date.now();
  if (!lastHealth || now - lastHealth.at > 5_000) {
    let ok = false;
    try {
      const report = await checkHealth(deps().db);
      ok = report.ok;
      if (!ok) {
        deps().logger.warn('health', {
          database: report.database,
          migrations: report.migrations,
          worker: report.worker,
        });
      }
    } catch {
      ok = false; // configuration incomplète : déjà journalisée au démarrage
    }
    lastHealth = { at: now, ok };
  }
  return Response.json(
    { status: lastHealth.ok ? 'ok' : 'unavailable' },
    { status: lastHealth.ok ? 200 : 503, headers: { 'cache-control': 'no-store' } },
  );
}

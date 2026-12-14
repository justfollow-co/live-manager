/**
 * Vérifications au démarrage du serveur (instrumentation.ts) : une variable d'environnement manque ou est
 * invalide → le processus s'arrête aussitôt, au lieu d'échouer à chaque requête (docs/04 §8, docs/08). Le
 * journal nomme les variables, jamais leurs valeurs.
 */
import { createLogger, loadServerEnv } from '@live-manager/services';

export function checkStartup(): void {
  try {
    loadServerEnv();
  } catch (error) {
    createLogger().error('startup', error);
    process.exit(1);
  }
}

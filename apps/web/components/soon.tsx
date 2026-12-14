import { fr } from '@/messages/fr';

/**
 * Pastille « bientôt » : une fonction visible mais pas encore active. Toujours par ce composant, jamais à la main :
 * son marqueur `data-soon` est cherché dans la compilation de production (`pnpm check:soon`), qui échoue s'il en
 * reste une fois l'étape 5 validée (docs/08, liste de contrôle).
 */
export function Soon() {
  return (
    <span className="chip" data-soon="">
      {fr.common.soon}
    </span>
  );
}

import type { ConnectTutorial } from '../types';
import { REQUIRED_SCOPES } from './constants';

/** Libellés exacts des cases chez Whatnot (docs/06 §5, ⚠︎ à revérifier sur un vrai compte). */
const SCOPE_LABELS: Record<(typeof REQUIRED_SCOPES)[number], { label: string; note?: string }> = {
  'read:orders': { label: 'Read your orders' },
  'read:shows': { label: 'Read your shows' },
  'read:reports': { label: 'Read your financial reports' },
  'write:reports': {
    label: 'Generate reports about your finances',
    note: 'pour récupérer tes frais ; ça ne modifie rien chez toi',
  },
  'read:inventory': { label: 'Read your product inventory' },
};

/** « Whatnot — Connecter ton compte » : contenu de docs/06 §5, repris tel quel. */
export const CONNECT_TUTORIAL: ConnectTutorial = {
  title: 'Connecter ton compte Whatnot',
  purpose:
    'Tes lives et tes commandes Whatnot arrivent tout seuls, tu n’as plus rien à télécharger.',
  when: 'Une seule fois',
  device: 'Sur ordinateur, avec le compte titulaire de la boutique Whatnot',
  steps: [
    {
      title: 'Ouvre ton espace développeur Whatnot',
      text: 'Onglet « Personal access tokens ».',
      link: {
        label: 'Ouvrir Whatnot',
        url: 'https://www.whatnot.com/dashboard/developer?tab=tokens',
      },
    },
    {
      title: 'Clique sur « Generate new token »',
      text: 'Donne-lui un nom : « Live Manager ».',
    },
    {
      title: 'Coche ces cinq cases, et seulement celles-là',
      text: 'Ne coche rien d’autre : Live Manager n’a pas besoin de toucher à tes commandes, tes colis ou tes fiches.',
      checklist: REQUIRED_SCOPES.map((code) => ({ code, ...SCOPE_LABELS[code] })),
    },
    {
      title: 'Choisis « No expiration »',
      text: 'Ou la durée la plus longue. Si ta clé expire, on te préviendra une semaine avant.',
    },
    {
      title: 'Copie la clé et colle-la ici',
      text: 'Whatnot ne l’affiche qu’une fois.',
    },
  ],
  keyPrefix: 'wn_pat_tk_',
  reassurance:
    'Ta clé est chiffrée, on ne s’en sert que pour lire tes ventes et tes frais, et tu peux la supprimer à tout moment ici ou sur Whatnot.',
};

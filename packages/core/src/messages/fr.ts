/**
 * Textes du moteur destinés à l'utilisateur, en français, centralisés pour une traduction future.
 * Formulations de docs/06 §6. Aucun nom de canal ici : il est passé en paramètre (libellé de l'adaptateur).
 */
export const messagesFr = {
  errors: {
    unrecognized_file: () => 'On ne reconnaît pas ce fichier.',
    unreadable_file: () =>
      'Ce fichier ne s’ouvre pas. Télécharge-le à nouveau et dépose-le sans l’ouvrir.',
    empty_file: () => 'Ce fichier est vide.',
    missing_column: (p: { channel: string; column: string }) =>
      `${p.channel} a peut-être changé son fichier. Il manque la colonne “${p.column}”.`,
    missing_sheet: (p: { channel: string; sheet: string }) =>
      `${p.channel} a peut-être changé son fichier. Il manque la feuille “${p.sheet}”.`,
    file_modified: () =>
      'Ce fichier a été modifié. Télécharge-le à nouveau et dépose-le sans l’ouvrir.',
    invalid_context: () => 'Réglage de la boutique invalide.',
  },
  warnings: {
    unreadable_value: (p: { column: string; row: number; count: number }) =>
      p.count > 1
        ? `${p.count} valeurs illisibles dans la colonne “${p.column}” (première : ligne ${p.row}) : ignorées.`
        : `Valeur illisible dans la colonne “${p.column}”, ligne ${p.row} : ignorée.`,
    order_without_date: (p: { orders: number }) =>
      p.orders > 1
        ? `${p.orders} commandes sans date : ignorées.`
        : 'Une commande sans date : ignorée.',
    report_not_ready: () =>
      'Le rapport financier n’est pas encore prêt : les frais arriveront à la prochaine actualisation.',
    partial_export: () => 'Ce fichier ne contient que les commandes d’un seul statut.',
    duplicate_file: () => 'Fichier déjà importé.',
    unknown_country: (p: { name: string; orders: number }) =>
      p.orders > 1
        ? `Pays non reconnu : “${p.name}” (${p.orders} commandes). Gardé tel quel, sans code pays.`
        : `Pays non reconnu : “${p.name}” (1 commande). Gardé tel quel, sans code pays.`,
  },
} as const;

export type ErrorCode = keyof typeof messagesFr.errors;
export type WarningCode = keyof typeof messagesFr.warnings;

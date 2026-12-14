/**
 * Textes français envoyés par le serveur (e-mails). Règle : un e-mail ne contient jamais de données de ventes
 * ni de clientes, seulement le code (décision du 14/12/2026).
 */
export const fr = {
  emails: {
    verifyEmail: {
      subject: 'Ton code de confirmation',
      text: (code: string) =>
        `Ton code : ${code}\n\nIl est valable 10 minutes.\n\nSi tu n'as pas créé de compte, ignore ce message.`,
    },
    resetPassword: {
      subject: 'Ton code pour changer de mot de passe',
      text: (code: string) =>
        `Ton code : ${code}\n\nIl est valable 10 minutes.\n\nSi tu n'as rien demandé, ignore ce message : ton mot de passe ne change pas.`,
    },
    existingAccount: {
      subject: 'Quelqu’un a voulu créer un compte avec ton adresse',
      text: () =>
        "Quelqu'un a voulu créer un compte avec ton adresse, qui en a déjà un.\n\n" +
        "Si c'était toi, connecte-toi, ou demande un code pour changer de mot de passe.\n\nSinon, ignore ce message.",
    },
  },
  /** Messages d'erreur des services et de l'API (codes de errors.ts). */
  errors: {
    unauthenticated: 'Connecte-toi pour continuer.',
    email_not_verified: 'Confirme d’abord ton adresse e-mail.',
    forbidden_origin: 'Demande refusée.',
    workspace_review_required: 'Dis-nous d’abord si cette boutique est la tienne.',
    workspace_missing: 'Crée d’abord ta boutique.',
    workspace_exists: 'Tu as déjà une boutique.',
    onboarding_order: 'Termine d’abord l’étape précédente.',
    not_found: 'Introuvable.',
    invalid_input: 'Vérifie ce que tu as saisi.',
    unknown_channel: 'Canal inconnu.',
    channel_not_connectable: 'Ce canal ne se connecte pas par clé.',
    internal: 'Un problème est survenu de notre côté. Réessaie dans un instant.',
  },
} as const;

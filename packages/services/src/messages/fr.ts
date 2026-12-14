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
} as const;

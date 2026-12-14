/**
 * Textes français envoyés par le serveur (e-mails). Règle : un e-mail ne contient jamais de données de ventes
 * ni de clientes, seulement le code (décision du 14/12/2026).
 */
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Gabarit minimal : pas d'image, pas de suivi, lisible sans CSS. */
const emailHtml = (body: string) =>
  `<!doctype html><html lang="fr"><body style="margin:0;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;font-size:16px;line-height:1.5;color:#111827">${body}</body></html>`;

export const fr = {
  emails: {
    verifyEmail: {
      subject: 'Ton code de confirmation',
      text: (code: string) =>
        `Ton code : ${code}\n\nIl est valable 10 minutes.\n\nSi tu n'as pas créé de compte, ignore ce message.`,
    },
    // Le bouton d'abord, le code ensuite (décision du 14/12/2026). Le lien porte le jeton dans son fragment.
    resetPassword: {
      subject: 'Choisis un nouveau mot de passe',
      text: (code: string, link: string) =>
        `Choisis un nouveau mot de passe :\n${link}\n(lien valable 30 minutes)\n\n` +
        `Ou tape ce code dans l'application. Ton code : ${code}\nIl est valable 10 minutes.\n\n` +
        "Si tu n'as rien demandé, ignore ce message : ton mot de passe ne change pas.",
      html: (code: string, link: string) =>
        emailHtml(
          `<p style="margin:0 0 24px"><a href="${escapeHtml(link)}" style="display:inline-block;padding:14px 22px;border-radius:10px;background:#111827;color:#ffffff;font-weight:600;text-decoration:none">Choisir un nouveau mot de passe</a></p>` +
            '<p style="margin:0 0 24px;color:#4b5563">Lien valable 30 minutes.</p>' +
            `<p style="margin:0 0 8px">Ou tape ce code dans l'application :</p>` +
            `<p style="margin:0 0 8px;font-size:28px;font-weight:700;letter-spacing:6px">${escapeHtml(code)}</p>` +
            '<p style="margin:0 0 24px;color:#4b5563">Valable 10 minutes.</p>' +
            `<p style="margin:0;color:#6b7280;font-size:13px">Si tu n'as rien demandé, ignore ce message : ton mot de passe ne change pas.</p>`,
        ),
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

/**
 * Comptes : Better Auth, auto-hébergé (docs/04 §2 et §8).
 *
 * - E-mail et mot de passe ; on entre tout de suite, la confirmation de l'adresse vient après, par un code à
 *   6 chiffres (décisions du 14/12/2026). Le code expire au bout de 10 minutes, accepte 5 essais, ne se renvoie
 *   qu'une fois par minute, et n'est stocké qu'en empreinte HMAC (jamais en clair).
 * - Mot de passe oublié : par code aussi, pour rester dans l'application sur téléphone.
 * - Réponses identiques qu'une adresse ait un compte ou non (inscription, mot de passe oublié, renvoi du code).
 * - Limites par IP (Better Auth, stockées en base) et par adresse (address-limit.ts).
 * - Journal : rien de Better Auth n'est écrit tel quel (il journalise des adresses et des objets d'erreur).
 * - « Mot de passe oublié » réussi (décision A du 14/12/2026) : preuve que la personne possède l'adresse. Le mot
 *   de passe est remplacé, l'adresse passe à « confirmée » (Better Auth), toutes les sessions sont fermées, le
 *   compteur de connexion de l'adresse repart de zéro. Si l'adresse n'avait jamais été confirmée, le compte est
 *   marqué : la première connexion demandera à qui est la boutique (workspace/review.ts) — ou, si la boutique
 *   n'a que ses réglages de démarrage, elle est effacée aussitôt (onUnverifiedReset).
 * - Mot de passe oublié : l'e-mail porte aussi un lien à jeton long (reset-link.ts), que les mauvais codes d'un
 *   tiers ne bloquent pas et qu'une nouvelle demande n'annule pas.
 */
import { createHmac } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { emailOTP } from 'better-auth/plugins';
import type { Pool } from 'pg';
import type { Logger } from '@live-manager/db';
import type { ServerEnv } from '../env';
import type { Mailer } from '../mailer';
import { fr } from '../messages/fr';
import { clearAddressLimit, overAddressLimit } from './address-limit';
import { RESET_LINK_PATH, issueResetLink, resetLinkPlugin, type ResetUser } from './reset-link';

export const OTP = { length: 6, expiresInSeconds: 10 * 60, allowedAttempts: 5 } as const;

/** Les seuls chemins de Better Auth servis par l'application ; tout autre répond 404. */
export const AUTH_PATHS = [
  '/sign-up/email',
  '/sign-in/email',
  '/sign-out',
  '/get-session',
  '/email-otp/send-verification-otp',
  '/email-otp/verify-email',
  '/email-otp/request-password-reset',
  '/email-otp/reset-password',
  RESET_LINK_PATH,
] as const;

/** Limites par IP (fenêtre en secondes). Le reste : 60 requêtes par minute. */
const IP_RULES = {
  '/sign-up/email': { window: 10 * 60, max: 5 },
  '/sign-in/email': { window: 10 * 60, max: 20 },
  '/email-otp/send-verification-otp': { window: 60, max: 3 },
  '/email-otp/request-password-reset': { window: 60, max: 3 },
  '/email-otp/verify-email': { window: 10 * 60, max: 15 },
  '/email-otp/reset-password': { window: 10 * 60, max: 15 },
  [RESET_LINK_PATH]: { window: 10 * 60, max: 15 },
};

export type AuthDeps = {
  env: Pick<ServerEnv, 'APP_URL' | 'BETTER_AUTH_SECRET' | 'NODE_ENV'>;
  /** connexions en lm_auth, schéma auth par défaut */
  pool: Pool;
  mailer: Mailer;
  logger: Logger;
  /**
   * Réinitialisation réussie sur une adresse jamais confirmée : renvoie vrai si la boutique doit être confirmée
   * par l'écran de choix (elle contient des données) ; sinon la boutique de démarrage a déjà été effacée.
   * Absent : l'écran de choix est toujours demandé.
   */
  onUnverifiedReset?: (userId: string) => Promise<boolean>;
};

export function createAuth({ env, pool, mailer, logger, onUnverifiedReset }: AuthDeps) {
  const otpDigest = (otp: string) =>
    createHmac('sha256', env.BETTER_AUTH_SECRET).update(otp).digest('base64url');

  // L'envoi n'est pas attendu : la réponse part aussi vite qu'il y ait un compte ou non.
  const sendLater = (to: string, subject: string, text: string, html?: string) => {
    void mailer
      .send({ to, subject, text, ...(html !== undefined && { html }) })
      .catch((error: unknown) => logger.error('auth.email', error));
  };

  /** Après un nouveau mot de passe, par code ou par lien ; `user` tel qu'il était avant. */
  const afterReset = async (user: ResetUser) => {
    if (!user.emailVerified) {
      const review = onUnverifiedReset ? await onUnverifiedReset(user.id) : true;
      if (review) {
        await pool.query('update "user" set "workspaceReviewRequired" = true where id = $1', [
          user.id,
        ]);
      }
    }
    await clearAddressLimit(pool, env.BETTER_AUTH_SECRET, '/sign-in/email', user.email);
    // Le mot de passe a changé : ni les autres liens ni le code en cours ne servent plus.
    await pool.query('delete from reset_link where "userId" = $1 and used_at is null', [user.id]);
    await pool.query('delete from verification where identifier = $1', [
      `forget-password-otp-${user.email.toLowerCase()}`,
    ]);
  };

  return betterAuth({
    appName: 'Live Manager',
    baseURL: env.APP_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.APP_URL],
    database: pool,
    disabledPaths: [
      // liens par e-mail et connexions par code : remplacés par les codes des chemins de AUTH_PATHS
      '/sign-in/email-otp',
      '/forget-password/email-otp',
      '/request-password-reset',
      '/reset-password',
      '/send-verification-email',
      '/verify-email',
      '/email-otp/check-verification-otp',
      '/email-otp/request-email-change',
      '/email-otp/change-email',
      '/change-email',
    ],
    emailAndPassword: {
      enabled: true,
      // Réponse générique à l'inscription : identique qu'il existe déjà un compte ou non (la couche de service
      // ouvre ensuite la session, voir signUp dans account.ts).
      autoSignIn: false,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      onExistingUserSignUp: async ({ user }) => {
        sendLater(user.email, fr.emails.existingAccount.subject, fr.emails.existingAccount.text());
      },
      revokeSessionsOnPasswordReset: true,
      // Appelé une fois le mot de passe remplacé, avec le compte tel qu'il était avant (emailVerified d'avant).
      onPasswordReset: async ({ user }) => {
        await afterReset({ id: user.id, email: user.email, emailVerified: user.emailVerified });
      },
    },
    user: {
      additionalFields: {
        // 0007 : la boutique de ce compte doit être confirmée (ou effacée) à la prochaine connexion.
        workspaceReviewRequired: {
          type: 'boolean',
          required: false,
          defaultValue: false,
          input: false,
        },
      },
    },
    session: { expiresIn: 30 * 24 * 3600, updateAge: 24 * 3600 },
    advanced: {
      database: { generateId: 'uuid' },
      cookiePrefix: 'lm',
      // Better Auth coupe la vérification d'origine sous les tests : on la force partout, pour tester ce qui
      // tourne en production.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      useSecureCookies: env.NODE_ENV === 'production',
      // L'application n'est joignable qu'à travers Caddy, qui écrit X-Forwarded-For.
      ipAddress: { ipAddressHeaders: ['x-forwarded-for'] },
    },
    rateLimit: { enabled: true, storage: 'database', window: 60, max: 60, customRules: IP_RULES },
    logger: {
      level: 'warn',
      // Seulement le niveau et le message, nettoyés ; jamais les objets joints.
      log: (level, message) => {
        if (level === 'error') logger.error('auth', new Error(message));
        else if (level === 'warn') logger.warn('auth', { message });
      },
    },
    // Sans ce crochet, le routeur écrit lui-même chaque refus dans la console (journal par défaut de Better Auth,
    // qui ignore `logger.log`). Un refus attendu (4xx) n'est pas une erreur : rien n'est écrit. Le reste passe par
    // notre journal, nettoyé.
    onAPIError: {
      onError: (error) => {
        if (error instanceof APIError && error.statusCode < 500) return;
        logger.error('auth', error);
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const email = (ctx.body as { email?: unknown } | undefined)?.email;
        if (typeof email !== 'string') return;
        if (await overAddressLimit(pool, env.BETTER_AUTH_SECRET, ctx.path, email)) {
          throw new APIError('TOO_MANY_REQUESTS', {
            message: 'Too many requests',
            code: 'TOO_MANY_REQUESTS',
          });
        }
      }),
    },
    plugins: [
      emailOTP({
        otpLength: OTP.length,
        expiresIn: OTP.expiresInSeconds,
        allowedAttempts: OTP.allowedAttempts,
        storeOTP: { hash: async (otp) => otpDigest(otp) },
        disableSignUp: true,
        sendVerificationOnSignUp: false,
        sendVerificationOTP: async ({ email, otp, type }) => {
          if (type === 'email-verification') {
            sendLater(email, fr.emails.verifyEmail.subject, fr.emails.verifyEmail.text(otp));
          } else if (type === 'forget-password') {
            const link = await issueResetLink(pool, env.BETTER_AUTH_SECRET, env.APP_URL, email);
            if (!link) return;
            const mail = fr.emails.resetPassword;
            sendLater(email, mail.subject, mail.text(otp, link), mail.html(otp, link));
          }
        },
      }),
      resetLinkPlugin({ pool, secret: env.BETTER_AUTH_SECRET, afterReset }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

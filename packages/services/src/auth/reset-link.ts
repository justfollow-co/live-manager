/**
 * Lien « Choisis un nouveau mot de passe » (décision du 14/12/2026), à côté du code à 6 chiffres.
 * - Jeton de 32 octets aléatoires, dans le fragment de l'adresse (#jeton=…) : jamais dans un chemin ni un
 *   paramètre, donc jamais dans un journal de serveur ni dans un Referer. La page le lit et l'envoie par POST.
 * - Stocké en empreinte HMAC (secret de l'application, domaine distinct de celui des codes), usage unique,
 *   valable 30 minutes. Les 3 derniers jetons non expirés restent valables.
 * - Aucun compteur d'essais par adresse : les mauvais codes tapés par un tiers ne bloquent pas le lien. Seule la
 *   limite par IP de Better Auth s'applique (un jeton de 256 bits ne se devine pas).
 * - Le lien ne connecte jamais : il remplace le mot de passe et suit les règles b, c et d de la décision A
 *   (afterReset), comme le code.
 */
import { createHmac, randomBytes } from 'node:crypto';
import type { BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import type { Pool } from 'pg';
import { z } from 'zod';

export const RESET_LINK = { bytes: 32, expiresInSeconds: 30 * 60, keep: 3 } as const;
export const RESET_LINK_PATH = '/password-reset/link';
/** Page de l'application qui lit le fragment. */
export const RESET_PAGE = '/nouveau-mot-de-passe';

export const resetLinkDigest = (secret: string, token: string) =>
  createHmac('sha256', secret).update(`reset-link:${token}`).digest('base64url');

/** Crée un jeton pour le compte de cette adresse et renvoie le lien, ou null s'il n'y a pas de compte. */
export async function issueResetLink(
  pool: Pool,
  secret: string,
  appUrl: string,
  email: string,
): Promise<string | null> {
  const token = randomBytes(RESET_LINK.bytes).toString('base64url');
  const { rows } = await pool.query<{ userId: string }>(
    `insert into reset_link ("userId", token_hash, expires_at)
     select id, $2, clock_timestamp() + make_interval(secs => $3) from "user" where email = lower($1)
     returning "userId"`,
    [email, resetLinkDigest(secret, token), RESET_LINK.expiresInSeconds],
  );
  const userId = rows[0]?.userId;
  if (!userId) return null;
  // Seuls les 3 derniers jetons encore utilisables restent ; les autres disparaissent.
  await pool.query(
    `delete from reset_link where "userId" = $1 and id not in (
       select id from reset_link
        where "userId" = $1 and used_at is null and expires_at > clock_timestamp()
        order by created_at desc limit $2)`,
    [userId, RESET_LINK.keep],
  );
  return `${new URL(RESET_PAGE, appUrl).toString()}#jeton=${token}`;
}

export type ResetUser = { id: string; email: string; emailVerified: boolean };

export function resetLinkPlugin(opts: {
  pool: Pool;
  secret: string;
  /** règles b, c, d de la décision A, avec le compte tel qu'il était avant */
  afterReset: (user: ResetUser) => Promise<void>;
}) {
  return {
    id: 'lm-reset-link',
    endpoints: {
      resetPasswordWithLink: createAuthEndpoint(
        RESET_LINK_PATH,
        {
          method: 'POST',
          body: z.object({ token: z.string().min(20).max(100), newPassword: z.string() }),
        },
        async (ctx) => {
          const { token, newPassword } = ctx.body;
          const { minPasswordLength, maxPasswordLength } = ctx.context.password.config;
          if (newPassword.length < minPasswordLength || newPassword.length > maxPasswordLength) {
            throw new APIError('BAD_REQUEST', {
              code: 'INVALID_PASSWORD_LENGTH',
              message: 'Invalid password length',
            });
          }
          // Consommé d'abord, en une requête : un jeton ne sert qu'une fois, même à deux demandes simultanées.
          const { rows } = await opts.pool.query<{ userId: string }>(
            `update reset_link set used_at = clock_timestamp()
              where token_hash = $1 and used_at is null and expires_at > clock_timestamp()
              returning "userId"`,
            [resetLinkDigest(opts.secret, token)],
          );
          const userId = rows[0]?.userId;
          const user = userId ? await ctx.context.internalAdapter.findUserById(userId) : null;
          if (!userId || !user) {
            throw new APIError('BAD_REQUEST', {
              code: 'INVALID_RESET_LINK',
              message: 'Invalid or expired link',
            });
          }
          const passwordHash = await ctx.context.password.hash(newPassword);
          await ctx.context.internalAdapter.deleteUserSessions(userId);
          if (await ctx.context.internalAdapter.findCredentialAccount(userId)) {
            await ctx.context.internalAdapter.updatePassword(userId, passwordHash);
          } else {
            await ctx.context.internalAdapter.createAccount({
              userId,
              providerId: 'credential',
              accountId: userId,
              password: passwordHash,
            });
          }
          await opts.afterReset({
            id: user.id,
            email: user.email,
            emailVerified: user.emailVerified,
          });
          if (!user.emailVerified) {
            await ctx.context.internalAdapter.updateUser(userId, { emailVerified: true });
          }
          return ctx.json({ success: true });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}

/**
 * Limites par adresse e-mail, en plus des limites par IP de Better Auth : un attaquant qui change d'IP reste
 * bloqué sur l'adresse visée, et une même IP ne peut pas viser cent adresses. L'adresse n'est jamais stockée :
 * seule son empreinte HMAC sert de clé, dans la table auth."rateLimit" de Better Auth.
 * La réponse est la même que l'adresse ait un compte ou non.
 */
import { createHmac } from 'node:crypto';
import type { Pool } from 'pg';
import { required } from '@live-manager/db';

export type AddressRule = { windowSeconds: number; max: number };

/** Chemins de Better Auth limités par adresse (fenêtre fixe). */
export const ADDRESS_RULES: Record<string, AddressRule> = {
  '/sign-in/email': { windowSeconds: 15 * 60, max: 10 },
  // Renvoi du code : un par minute (décision du 14/12/2026).
  '/email-otp/send-verification-otp': { windowSeconds: 60, max: 1 },
  '/email-otp/request-password-reset': { windowSeconds: 60, max: 1 },
  // Chaque code accepte 5 essais ; ceci borne aussi les essais d'un code à l'autre.
  '/email-otp/verify-email': { windowSeconds: 10 * 60, max: 10 },
  '/email-otp/reset-password': { windowSeconds: 10 * 60, max: 10 },
};

export function addressKey(secret: string, path: string, email: string): string {
  const digest = createHmac('sha256', secret)
    .update(email.trim().toLowerCase())
    .digest('base64url');
  return `address:${path}:${digest}`;
}

/** Compte une demande ; vrai si elle dépasse la limite. Atomique (une seule requête). */
export async function overAddressLimit(
  pool: Pool,
  secret: string,
  path: string,
  email: string,
  now: number = Date.now(),
): Promise<boolean> {
  const rule = ADDRESS_RULES[path];
  if (!rule) return false;
  const windowStart = now - rule.windowSeconds * 1000;
  // "lastRequest" porte ici le début de la fenêtre en cours.
  const { rows } = await pool.query<{ count: number }>(
    `insert into "rateLimit" ("key", "count", "lastRequest") values ($1, 1, $2)
     on conflict ("key") do update set
       "count" = case when "rateLimit"."lastRequest" <= $3 then 1 else "rateLimit"."count" + 1 end,
       "lastRequest" = case when "rateLimit"."lastRequest" <= $3 then $2 else "rateLimit"."lastRequest" end
     returning "count"`,
    [addressKey(secret, path, email), now, windowStart],
  );
  return required(rows[0], 'compteur').count > rule.max;
}

/** Remet à zéro le compteur d'une adresse (après une réinitialisation réussie du mot de passe). */
export async function clearAddressLimit(
  pool: Pool,
  secret: string,
  path: string,
  email: string,
): Promise<void> {
  await pool.query('delete from "rateLimit" where "key" = $1', [addressKey(secret, path, email)]);
}

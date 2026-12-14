/**
 * Envoi des e-mails par SMTP (docs/04 §8). En local, Mailpit les reçoit tous et n'en envoie aucun.
 */
import nodemailer from 'nodemailer';
import type { ServerEnv } from './env';

/** Un e-mail : texte brut toujours, HTML en plus quand il y a un bouton. */
export type Email = { to: string; subject: string; text: string; html?: string };
export type Mailer = { send: (email: Email) => Promise<void> };

export function createSmtpMailer(env: ServerEnv): Mailer {
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    // En production, STARTTLS est exigé sur un port non chiffré ; en local, Mailpit n'en propose pas.
    requireTLS: env.NODE_ENV === 'production' && !env.SMTP_SECURE,
    auth:
      env.SMTP_USER && env.SMTP_PASSWORD
        ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }
        : undefined,
  });
  return {
    send: async ({ to, subject, text, html }) => {
      await transport.sendMail({ from: env.SMTP_FROM, to, subject, text, ...(html && { html }) });
    },
  };
}

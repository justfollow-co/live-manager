/**
 * Aides des parcours : adresses de test, lecture des e-mails dans Mailpit, préparation de cas en base.
 * Jamais contre une base de production : refus si NODE_ENV vaut production.
 */
import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import pg from 'pg';

if (process.env.NODE_ENV === 'production')
  throw new Error('Parcours de test refusés en production.');

const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:8025';
export const PASSWORD = 'motdepasse-solide-1';

export const newEmail = () => `vendeuse-${randomUUID().slice(0, 8)}@exemple.test`;

async function admin<T>(run: (client: pg.Client) => Promise<T>): Promise<T> {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error('DATABASE_ADMIN_URL manquante pour les parcours.');
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

/** Les parcours inscrivent plusieurs comptes depuis la même IP : on repart d'un compteur vide. */
export const resetRateLimits = () =>
  admin((c) => c.query('delete from auth."rateLimit"').then(() => undefined));

/** Une ligne de données dans la boutique de ce compte (seuil de l'écran de choix). */
export const addDataRow = (email: string) =>
  admin((c) =>
    c
      .query(
        `insert into articles (workspace_id, name)
         select m.workspace_id, 'Robe' from workspace_members m
         join auth."user" u on u.id = m.user_id where u.email = $1`,
        [email],
      )
      .then((r) => expect(r.rowCount).toBe(1)),
  );

type MailSummary = { ID: string; Subject: string; Created: string; To: { Address: string }[] };
type Mail = { Text: string; HTML: string };

/** Dernier e-mail reçu par cette adresse avec ce sujet. */
export async function lastMail(to: string, subject: string): Promise<Mail> {
  for (let i = 0; i < 50; i++) {
    const response = await fetch(
      `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`,
    );
    const list = (await response.json()) as { messages?: MailSummary[] };
    const found = (list.messages ?? []).find((m) => m.Subject === subject);
    if (found) return (await (await fetch(`${MAILPIT}/api/v1/message/${found.ID}`)).json()) as Mail;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Aucun e-mail « ${subject} »`);
}

export async function signUp(page: Page, email: string, password = PASSWORD) {
  await page.goto('/inscription');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
}

export async function onboard(page: Page, shop = 'Boutique Lila') {
  await page.waitForURL('**/demarrage');
  await page.getByLabel('Comment s’appelle ta boutique ?').fill(shop);
  await page.getByRole('button', { name: 'Continuer' }).click();
  // Aucun canal coché d'avance : « Continuer » attend un choix.
  await expect(page.getByRole('heading', { name: 'Tu vends où ?' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Whatnot/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByRole('button', { name: 'Continuer' })).toBeDisabled();
  await page.getByRole('button', { name: /Whatnot/ }).click();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /^Oui/ }).click();
  await page.getByRole('button', { name: /^Hors taxes/ }).click();
  await page.getByRole('button', { name: 'C’est parti' }).click();
  await page.waitForURL('**/importer');
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: /^Compte/ }).click();
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click();
  await page.waitForURL('**/connexion');
}

/** Sur téléphone, rien ne dépasse en largeur (docs/07 §8, point 4). */
export async function expectNoHorizontalScroll(page: Page) {
  const [scroll, inner] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    window.innerWidth,
  ]);
  expect(scroll).toBe(inner);
}

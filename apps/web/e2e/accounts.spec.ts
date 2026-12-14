import { expect, test } from '@playwright/test';
import {
  PASSWORD,
  addDataRow,
  expectNoHorizontalScroll,
  lastMail,
  newEmail,
  onboard,
  resetRateLimits,
  signOut,
  signUp,
} from './helpers';

test.beforeAll(resetRateLimits);

test('inscription → trois questions → Importer, sur téléphone, en moins d’une minute', async ({
  page,
}) => {
  const started = Date.now();
  await signUp(page, newEmail());
  await onboard(page);
  await expect(page.getByRole('heading', { name: 'Connecter ton compte Whatnot' })).toBeVisible();
  expect(Date.now() - started).toBeLessThan(60_000);
  for (const path of ['/importer', '/', '/lives', '/articles', '/argent', '/reglages']) {
    await page.goto(path);
    await expectNoHorizontalScroll(page);
  }
  await expect(page.getByRole('navigation', { name: 'Navigation' }).getByRole('link')).toHaveCount(
    5,
  );
});

test('inscription sur une adresse déjà prise : le message de connexion habituel, jamais « existe déjà »', async ({
  page,
}) => {
  const email = newEmail();
  await signUp(page, email);
  await page.waitForURL('**/demarrage');
  await page.context().clearCookies();

  await signUp(page, email, 'un-autre-mot-de-passe');
  const alert = page.getByRole('main').getByRole('alert');
  await expect(alert).toHaveText(/^Adresse ou mot de passe incorrect\./);
  await expect(alert.getByRole('link', { name: 'Mot de passe oublié ?' })).toHaveAttribute(
    'href',
    '/mot-de-passe-oublie',
  );
  await expect(page.locator('body')).not.toContainText(/existe/i);

  // Et c'est bien le message d'un mauvais mot de passe à la connexion.
  await page.goto('/connexion');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe').fill('un-autre-mot-de-passe');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText(
    'Adresse ou mot de passe incorrect.',
  );
});

test('lien de l’e-mail : jeton lu dans le fragment puis effacé, puis écran de choix avant tout le reste', async ({
  page,
}) => {
  const email = newEmail();
  await signUp(page, email);
  await onboard(page);
  await addDataRow(email);
  await signOut(page);

  await page.goto('/mot-de-passe-oublie');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByRole('button', { name: 'Recevoir l’e-mail' }).click();
  await expect(page.getByRole('heading', { name: 'Regarde tes e-mails' })).toBeVisible();
  const mail = await lastMail(email, 'Choisis un nouveau mot de passe');
  const link = /https?:\/\/\S+\/nouveau-mot-de-passe#jeton=[\w-]+/.exec(mail.Text)?.[0] ?? '';
  expect(link).not.toBe('');

  const requests: string[] = [];
  page.on('request', (r) => requests.push(`${r.url()} ${r.headers()['referer'] ?? ''}`));
  await page.goto(link);
  await expect(page.getByLabel('Nouveau mot de passe')).toBeVisible();
  await expect(page).toHaveURL(/\/nouveau-mot-de-passe$/);
  const token = link.split('#jeton=')[1] ?? '';
  expect(requests.some((r) => r.includes(token))).toBe(false);

  await page.getByLabel('Nouveau mot de passe').fill('nouveau-mdp-solide-2');
  await page.getByRole('button', { name: 'Changer le mot de passe' }).click();
  await page.waitForURL('**/connexion?motdepasse=change');

  // Le même lien ne sert pas deux fois.
  await page.goto(link);
  await page.getByLabel('Nouveau mot de passe').fill('encore-un-autre-3');
  await page.getByRole('button', { name: 'Changer le mot de passe' }).click();
  await expect(page.getByRole('main').getByRole('alert').first()).toContainText(
    'Ce lien ne marche plus',
  );

  await page.goto('/connexion');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe').fill('nouveau-mdp-solide-2');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.waitForURL('**/boutique-existante');
  await expect(page.getByRole('heading')).toHaveText(
    /^Une boutique existe déjà sur ce compte, créée le \d{1,2} \S+ \d{4}\.$/,
  );
  for (const path of ['/', '/importer', '/reglages', '/demarrage']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/boutique-existante$/);
  }

  // Rien de choisi à l'arrivée : bouton désactivé. Libellé selon la carte choisie.
  const action = page.getByRole('button', { name: /^(Continuer|Tout effacer)$/ });
  await expect(action).toHaveText('Continuer');
  await expect(action).toBeDisabled();
  await page.getByRole('button', { name: /C’est la mienne, je la garde/ }).click();
  await expect(action).toHaveText('Continuer');
  await expect(action).toBeEnabled();
  await expect(action).not.toHaveClass(/btn-danger/);
  await page.getByRole('button', { name: /Je repars de zéro/ }).click();
  await expect(action).toHaveText('Tout effacer');
  await expect(action).toHaveClass(/btn-danger/);
  await action.click();
  await page.waitForURL('**/demarrage');
  await expect(page.getByLabel('Comment s’appelle ta boutique ?')).toHaveValue('');
});

test('« mot de passe oublié » reste ouvert, et le mot de passe d’origine ne sert plus après un changement par code', async ({
  page,
}) => {
  const email = newEmail();
  await signUp(page, email);
  await page.waitForURL('**/demarrage');
  await page.context().clearCookies();
  await page.goto('/mot-de-passe-oublie');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByRole('button', { name: 'Recevoir l’e-mail' }).click();
  const mail = await lastMail(email, 'Choisis un nouveau mot de passe');
  expect(mail.HTML.indexOf('Choisir un nouveau mot de passe')).toBeLessThan(
    mail.HTML.indexOf(/Ton code : (\d{6})/.exec(mail.Text)?.[1] ?? '∅'),
  );
  await page.getByLabel('Code à 6 chiffres').fill(/Ton code : (\d{6})/.exec(mail.Text)?.[1] ?? '');
  await page.getByLabel('Nouveau mot de passe').fill('nouveau-mdp-solide-2');
  await page.getByRole('button', { name: 'Changer le mot de passe' }).click();
  await page.waitForURL('**/connexion?motdepasse=change');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe').fill(PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toHaveText(
    'Adresse ou mot de passe incorrect.',
  );
});

test('sans JavaScript, envoyer un formulaire ne met jamais l’adresse ni le mot de passe dans l’URL', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  for (const path of ['/connexion', '/inscription']) {
    await page.goto(path);
    await page.getByLabel('Adresse e-mail').fill('quelquun@exemple.test');
    await page.getByLabel('Mot de passe').fill('secret-a-ne-pas-voir');
    await page.getByLabel('Mot de passe').press('Enter');
    await page.waitForLoadState();
    expect(page.url()).not.toContain('secret');
    expect(page.url()).not.toContain('exemple.test');
  }
  await context.close();
});

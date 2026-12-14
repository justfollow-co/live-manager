/**
 * Parcours complet au clavier (docs/07 §8, point 6) : aucun clic. Chaque élément est atteint par Tab, et son
 * focus est visible.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { PASSWORD, newEmail, resetRateLimits } from './helpers';

test.beforeAll(resetRateLimits);

/** Avance par Tab jusqu'à l'élément visé (au plus `max` fois) ; vérifie que son focus se voit. */
async function tabTo(page: Page, target: Locator, max = 40) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) {
      const outline = await target.evaluate((el) => getComputedStyle(el).outlineStyle);
      const ring = await target.evaluate((el) => getComputedStyle(el).boxShadow);
      expect(outline !== 'none' || ring !== 'none', 'focus visible').toBe(true);
      return;
    }
  }
  throw new Error(`Jamais atteint au clavier : ${target.toString()}`);
}

test('inscription, trois questions, Importer, Réglages et menu du compte, au clavier seulement', async ({
  page,
}) => {
  const email = newEmail();

  await page.goto('/inscription');
  await page.waitForLoadState('networkidle'); // page prête (React a pris la main)
  await tabTo(page, page.getByLabel('Adresse e-mail'));
  await page.keyboard.type(email);
  await tabTo(page, page.getByLabel('Mot de passe'));
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press('Enter');

  // Question 1 : le champ a déjà le focus.
  await page.waitForURL('**/demarrage');
  await page.waitForLoadState('networkidle');
  await expect(page.getByLabel('Comment s’appelle ta boutique ?')).toBeFocused();
  await page.keyboard.type('Boutique Clavier');
  await page.keyboard.press('Enter');

  // Question 2 : le focus va sur la question, puis on coche un canal à l'Espace.
  await expect(page.getByRole('heading', { name: 'Tu vends où ?' })).toBeFocused();
  await tabTo(page, page.getByRole('button', { name: /Whatnot/ }));
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: /Whatnot/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await tabTo(page, page.getByRole('button', { name: 'Continuer' }));
  await page.keyboard.press('Enter');

  // Question 3.
  await expect(
    page.getByRole('heading', { name: 'Tu factures la TVA à tes clientes ?' }),
  ).toBeFocused();
  await tabTo(page, page.getByRole('button', { name: /^Non/ }));
  await page.keyboard.press('Space');
  await tabTo(page, page.getByRole('button', { name: /^Toutes taxes comprises/ }));
  await page.keyboard.press('Space');
  await tabTo(page, page.getByRole('button', { name: 'C’est parti' }));
  await page.keyboard.press('Enter');

  // Importer : le premier Tab propose d'aller au contenu ; le tutoriel se ferme et se rouvre.
  await page.waitForURL('**/importer');
  await page.waitForLoadState('networkidle');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Aller au contenu' })).toBeFocused();
  const tutorial = page.getByRole('heading', { name: 'Connecter ton compte Whatnot' });
  await expect(tutorial).toBeVisible();
  await tabTo(page, page.getByRole('button', { name: 'Fermer' }));
  await page.keyboard.press('Enter');
  await expect(tutorial).toBeHidden();
  await tabTo(page, page.getByRole('button', { name: 'Connecter' }));
  await page.keyboard.press('Enter');
  await expect(tutorial).toBeVisible();
  await tabTo(page, page.getByRole('link', { name: /Ouvrir Whatnot/ }));

  // Menu du compte : Entrée l'ouvre sur son premier choix, les flèches s'y déplacent, Échap le ferme.
  const account = page.getByRole('button', { name: /^Compte/ });
  await tabTo(page, account);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Réglages' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Thème' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(account).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp'); // depuis le premier, on boucle sur le dernier
  await expect(page.getByRole('menuitem', { name: 'Se déconnecter' })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByRole('menuitem', { name: 'Réglages' })).toBeFocused();
  await page.keyboard.press('Enter');

  // Réglages : nom, TVA, enregistrement.
  await page.waitForURL('**/reglages');
  await page.waitForLoadState('networkidle');
  await tabTo(page, page.getByRole('textbox', { name: 'Nom' }));
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('Boutique Renommée');
  await tabTo(
    page,
    page
      .getByRole('group', { name: 'Tu factures la TVA à tes clientes ?' })
      .getByRole('button', { name: 'Oui' }),
  );
  await page.keyboard.press('Space');
  await tabTo(page, page.getByRole('button', { name: 'Enregistrer' }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Enregistré' })).toBeVisible();
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('textbox', { name: 'Nom' })).toHaveValue('Boutique Renommée');

  // Se déconnecter depuis le menu, au clavier.
  await tabTo(page, account);
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Se déconnecter' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.waitForURL('**/connexion');
});

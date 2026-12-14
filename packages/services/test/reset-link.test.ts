/**
 * Lien « Choisis un nouveau mot de passe » (décision du 14/12/2026) : jeton long dans le fragment, haché, usage
 * unique, 30 minutes, 3 derniers valables, pas de compteur par adresse, jamais de connexion par lien.
 */
import { beforeAll, expect, it } from 'vitest';
import { describeDb } from '@live-manager/db/testing';
import { getSessionUser } from '../src/auth/account';
import { addressKey } from '../src/auth/address-limit';
import { RESET_LINK_PATH, RESET_PAGE } from '../src/auth/reset-link';
import { APP_URL, SECRET, enter, newEmail, newIp, useAuth, type AuthHarness } from './auth-harness';

describeDb('lien de réinitialisation', () => {
  const getHarness = useAuth();
  let h: AuthHarness;
  beforeAll(() => {
    h = getHarness();
  });

  /** Demande « mot de passe oublié » et renvoie le lien et le jeton reçus. */
  async function ask(email: string, ip = newIp()) {
    const reply = await h.post('/email-otp/request-password-reset', { email }, { ip });
    expect(reply.status).toBe(200);
    await h.flush();
    const mail = [...h.emails].reverse().find((e) => e.to === email);
    const link = /https?:\/\/\S+#jeton=[A-Za-z0-9_-]+/.exec(mail?.text ?? '')?.[0] ?? '';
    const token = /#jeton=([A-Za-z0-9_-]+)/.exec(link)?.[1] ?? '';
    return { mail, link, token };
  }

  /** « Une minute plus tard » : la limite d'une demande par minute et par adresse est levée. */
  const aMinuteLater = (email: string) =>
    h.pool.query('delete from "rateLimit" where "key" = $1', [
      addressKey(SECRET, '/email-otp/request-password-reset', email),
    ]);

  const useLink = (token: string, newPassword = 'nouveau-mot-de-passe-1', ip = newIp()) =>
    h.post(RESET_LINK_PATH, { token, newPassword }, { ip });

  const signIn = (email: string, password: string) => h.post('/sign-in/email', { email, password });

  it('l’e-mail : le bouton d’abord, le code ensuite ; le jeton seulement dans le fragment', async () => {
    const { email } = await enter(h);
    const { mail, link, token } = await ask(email);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 octets
    const url = new URL(link);
    expect(url.origin + url.pathname).toBe(`${APP_URL}${RESET_PAGE}`);
    expect(url.search).toBe('');
    expect(url.hash).toBe(`#jeton=${token}`);
    const html = mail?.html ?? '';
    const code = /Ton code : (\d{6})/.exec(mail?.text ?? '')?.[1] ?? '';
    expect(html.indexOf('Choisir un nouveau mot de passe')).toBeGreaterThan(-1);
    expect(html.indexOf('Choisir un nouveau mot de passe')).toBeLessThan(html.indexOf(code));
    expect(mail?.text.indexOf(link)).toBeLessThan(mail?.text.indexOf(code) ?? 0);
  });

  it('le lien change le mot de passe sans connecter, ferme les sessions, confirme l’adresse', async () => {
    const { email, cookie, password } = await enter(h);
    const { token } = await ask(email);
    const reply = await useLink(token, 'nouveau-mot-de-passe-2');
    expect(reply.status).toBe(200);
    expect(reply.cookie ?? '').not.toMatch(/session_token=[^;\s]/); // aucune session ouverte par le lien
    expect(await getSessionUser(h.auth, new Headers({ cookie }))).toBeNull();
    expect((await signIn(email, password)).status).toBe(401);
    const entered = await signIn(email, 'nouveau-mot-de-passe-2');
    expect(entered.status).toBe(200);
    expect(
      (await getSessionUser(h.auth, new Headers({ cookie: entered.cookie ?? '' })))?.emailVerified,
    ).toBe(true);
  });

  it('un tiers épuise les 10 essais de code : le lien fonctionne encore', async () => {
    const { email } = await enter(h);
    const { token } = await ask(email);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const wrong = await h.post(
        '/email-otp/reset-password',
        { email, otp: String(100000 + i), password: 'pirate-pirate-1' },
        { ip: newIp() },
      );
      statuses.push(wrong.status);
    }
    expect(statuses.at(-1)).toBe(429); // le code est bloqué pour l'adresse…
    expect((await useLink(token, 'nouveau-mot-de-passe-3')).status).toBe(200); // …pas le lien
    expect((await signIn(email, 'nouveau-mot-de-passe-3')).status).toBe(200);
  });

  it('un tiers redemande un code : le lien déjà reçu fonctionne encore', async () => {
    const { email } = await enter(h);
    const first = await ask(email);
    await aMinuteLater(email);
    const second = await ask(email); // demandé par le tiers : nouveau code, nouveau lien
    expect(second.token).not.toBe(first.token);
    expect((await useLink(first.token, 'nouveau-mot-de-passe-4')).status).toBe(200);
    expect((await signIn(email, 'nouveau-mot-de-passe-4')).status).toBe(200);
  });

  it('les 3 derniers liens restent valables, pas les plus anciens', async () => {
    const { email } = await enter(h);
    const tokens: string[] = [];
    for (let i = 0; i < 4; i++) {
      await aMinuteLater(email);
      tokens.push((await ask(email)).token);
    }
    const invalid = await useLink(tokens[0] ?? '');
    expect(invalid).toMatchObject({ status: 400, body: { code: 'INVALID_RESET_LINK' } });
    expect((await useLink(tokens[1] ?? '')).status).toBe(200);
  });

  it('un jeton ne sert qu’une fois ; après usage, les autres liens et le code ne servent plus', async () => {
    const { email } = await enter(h);
    const first = await ask(email);
    await aMinuteLater(email);
    const second = await ask(email);
    const code = /Ton code : (\d{6})/.exec(second.mail?.text ?? '')?.[1] ?? '';
    expect((await useLink(second.token)).status).toBe(200);
    expect((await useLink(second.token, 'encore-un-autre-1')).status).toBe(400);
    expect((await useLink(first.token, 'encore-un-autre-1')).status).toBe(400);
    const byCode = await h.post('/email-otp/reset-password', {
      email,
      otp: code,
      password: 'encore-un-autre-1',
    });
    expect(byCode.status).toBe(400);
  });

  it('un jeton expiré (plus de 30 minutes) est refusé', async () => {
    const { email } = await enter(h);
    const { token } = await ask(email);
    await h.pool.query(
      `update reset_link set expires_at = clock_timestamp() - interval '1 second'
        where "userId" = (select id from "user" where email = $1)`,
      [email],
    );
    expect(await useLink(token)).toMatchObject({
      status: 400,
      body: { code: 'INVALID_RESET_LINK' },
    });
  });

  it('jeton inconnu, mot de passe trop court : refusés ; une adresse sans compte ne reçoit aucun lien', async () => {
    expect((await useLink('a'.repeat(43))).status).toBe(400);
    const { email } = await enter(h);
    const { token } = await ask(email);
    expect((await useLink(token, 'court')).status).toBe(400);
    const before = h.emails.length;
    await h.post('/email-otp/request-password-reset', { email: newEmail() });
    await h.flush();
    expect(h.emails.length).toBe(before);
  });

  it('le jeton n’apparaît dans aucun journal, et la base n’en garde que l’empreinte', async () => {
    const { email } = await enter(h);
    const { token } = await ask(email);
    await useLink(token);
    await useLink(token); // refus, journalisé ou non
    expect(h.logs.join('\n')).not.toContain(token);
    const { rows } = await h.pool.query<{ row: string }>(
      'select row_to_json(r)::text as row from reset_link r',
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const { row } of rows) expect(row).not.toContain(token);
  });
});

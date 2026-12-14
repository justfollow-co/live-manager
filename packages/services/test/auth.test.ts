/**
 * Comptes (décisions du 14/12/2026) : entrée immédiate, code à 6 chiffres haché, 10 minutes, 5 essais, renvoi
 * une fois par minute, limites par adresse et par IP, réponses identiques qu'une adresse ait un compte ou non.
 */
import { createHash } from 'node:crypto';
import { getMigrations } from 'better-auth/db/migration';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { describeDb } from '@live-manager/db/testing';
import { getSessionUser, requireVerifiedEmail } from '../src/auth/account';
import { OTP } from '../src/auth/auth';
import { fr } from '../src/messages/fr';
import { newEmail, newIp, useAuth, type AuthHarness } from './auth-harness';

const PASSWORD = 'motdepasse-solide-1';

describeDb('comptes', () => {
  const getHarness = useAuth();
  let h: AuthHarness;

  beforeAll(() => {
    h = getHarness();
  });

  /** Inscription comme la fera l'écran : inscription, connexion, envoi du code. */
  async function signUp(email: string, password = PASSWORD, ip = newIp()) {
    const signUpReply = await h.post('/sign-up/email', { email, password, name: '' }, { ip });
    const signIn = await h.post('/sign-in/email', { email, password }, { ip });
    if (signIn.status === 200) {
      await h.post(
        '/email-otp/send-verification-otp',
        { email, type: 'email-verification' },
        { ip, cookie: signIn.cookie },
      );
    }
    await h.flush();
    return { signUpReply, signIn };
  }

  it("Better Auth n'attend aucune table ni colonne de plus que la migration 0002", async () => {
    const { toBeCreated, toBeAdded } = await getMigrations(h.auth.options);
    expect(toBeCreated.map((t) => t.table)).toEqual([]);
    expect(toBeAdded.map((t) => t.table)).toEqual([]);
  });

  it("on entre tout de suite ; l'adresse reste à confirmer et un code part", async () => {
    const email = newEmail();
    const { signIn } = await signUp(email);
    expect(signIn.status).toBe(200);
    expect(signIn.cookie).toMatch(/lm\.session_token=/);
    const user = await getSessionUser(h.auth, new Headers({ cookie: signIn.cookie ?? '' }));
    expect(user?.emailVerified).toBe(false);
    expect(() => requireVerifiedEmail(user ?? { emailVerified: false })).toThrow(/non confirmée/);
    const mails = h.emails.filter((e) => e.to === email);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.subject).toBe('Ton code de confirmation');
    expect(h.lastCode(email)).toMatch(/^\d{6}$/);
  });

  it("l'e-mail ne contient que le code, aucune autre donnée", async () => {
    const email = newEmail();
    await signUp(email);
    const mail = h.emails.find((e) => e.to === email);
    expect(mail).toEqual({
      to: email,
      ...fr.emails.verifyEmail,
      text: fr.emails.verifyEmail.text(h.lastCode(email)),
    });
  });

  it("le code n'est jamais stocké en clair, ni en simple empreinte SHA-256", async () => {
    const email = newEmail();
    await signUp(email);
    const code = h.lastCode(email);
    const { rows } = await h.db.admin.query<{ value: string }>(
      'select value from auth.verification where identifier like $1',
      [`%${email}%`],
    );
    expect(rows).toHaveLength(1);
    const stored = rows[0]?.value ?? '';
    expect(stored).not.toContain(code);
    expect(stored).not.toContain(createHash('sha256').update(code).digest('base64url'));
    expect(stored).not.toContain(createHash('sha256').update(code).digest('hex'));
  });

  it('le bon code confirme l’adresse', async () => {
    const email = newEmail();
    const { signIn } = await signUp(email);
    const reply = await h.post(
      '/email-otp/verify-email',
      { email, otp: h.lastCode(email) },
      { cookie: signIn.cookie },
    );
    expect(reply.status).toBe(200);
    const user = await getSessionUser(h.auth, new Headers({ cookie: signIn.cookie ?? '' }));
    expect(user?.emailVerified).toBe(true);
    expect(() => requireVerifiedEmail(user ?? { emailVerified: false })).not.toThrow();
  });

  describe('code de confirmation : la session du compte concerné est obligatoire', () => {
    /** Tout ce qui pourrait bouger : limites (IP et adresse), codes et leurs essais, e-mails partis. */
    async function counters(email: string) {
      const limits = await h.db.admin.query(
        'select key, count, "lastRequest" from auth."rateLimit" order by key',
      );
      const codes = await h.db.admin.query(
        'select identifier, value, "expiresAt" from auth.verification where identifier like $1 order by identifier',
        [`%${email}%`],
      );
      await h.flush();
      return {
        limits: limits.rows,
        codes: codes.rows,
        mails: h.emails.filter((m) => m.to === email).length,
      };
    }

    /** Compte connecté dont aucun code n'est encore parti. */
    async function signedInWithoutCode(email: string) {
      await h.post('/sign-up/email', { email, password: PASSWORD, name: '' });
      const signIn = await h.post('/sign-in/email', { email, password: PASSWORD });
      await h.flush();
      return signIn.cookie;
    }

    it('demande sans session : 401, aucun e-mail, aucun compteur ne bouge', async () => {
      const email = newEmail();
      await signedInWithoutCode(email);
      const before = await counters(email);
      expect(before.codes).toHaveLength(0);
      const reply = await h.post('/email-otp/send-verification-otp', {
        email,
        type: 'email-verification',
      });
      expect(reply.status).toBe(401);
      expect(await counters(email)).toEqual(before);
    });

    it('renvoi sans session : 401, le code en cours ne change pas, aucun e-mail, aucun compteur ne bouge', async () => {
      const email = newEmail();
      await signUp(email); // un code est parti, avec la session
      const before = await counters(email);
      expect(before.codes).toHaveLength(1);
      expect(before.mails).toBe(1);
      await h.db.admin.query(
        `update auth."rateLimit" set "lastRequest" = "lastRequest" - 61000 where key like 'address:%'`,
      );
      const moved = await counters(email);
      const reply = await h.post('/email-otp/send-verification-otp', {
        email,
        type: 'email-verification',
      });
      expect(reply.status).toBe(401);
      expect(await counters(email)).toEqual(moved);
    });

    it('saisie sans session : 401, même avec le bon code ; l’adresse reste à confirmer, aucun essai compté', async () => {
      const email = newEmail();
      const { signIn } = await signUp(email);
      const before = await counters(email);
      const reply = await h.post('/email-otp/verify-email', { email, otp: h.lastCode(email) });
      expect(reply.status).toBe(401);
      expect(await counters(email)).toEqual(before);
      const user = await getSessionUser(h.auth, new Headers({ cookie: signIn.cookie ?? '' }));
      expect(user?.emailVerified).toBe(false);
      // Le code sert encore à la vendeuse, avec sa session.
      const own = await h.post(
        '/email-otp/verify-email',
        { email, otp: h.lastCode(email) },
        { cookie: signIn.cookie },
      );
      expect(own.status).toBe(200);
    });

    it('avec la session d’un autre compte : 403, rien ne part, rien ne bouge', async () => {
      const victim = newEmail();
      await signUp(victim);
      const { signIn: other } = await signUp(newEmail());
      const before = await counters(victim);
      const send = await h.post(
        '/email-otp/send-verification-otp',
        { email: victim, type: 'email-verification' },
        { cookie: other.cookie },
      );
      const verify = await h.post(
        '/email-otp/verify-email',
        { email: victim, otp: h.lastCode(victim) },
        { cookie: other.cookie },
      );
      expect([send.status, verify.status]).toEqual([403, 403]);
      expect(await counters(victim)).toEqual(before);
    });

    it('ce chemin ne sert qu’à confirmer l’adresse : un autre type de code est refusé', async () => {
      const email = newEmail();
      const cookie = await signedInWithoutCode(email);
      const before = await counters(email);
      const reply = await h.post(
        '/email-otp/send-verification-otp',
        { email, type: 'forget-password' },
        { cookie },
      );
      expect(reply.status).toBe(400);
      expect(await counters(email)).toEqual(before);
    });
  });

  it(`${OTP.allowedAttempts} essais par code, puis même le bon code est refusé`, async () => {
    const email = newEmail();
    const { signIn } = await signUp(email);
    const cookie = signIn.cookie;
    const code = h.lastCode(email);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < OTP.allowedAttempts; i++) {
      const reply = await h.post('/email-otp/verify-email', { email, otp: wrong }, { cookie });
      expect(reply.status, `essai ${i + 1}`).toBe(400);
    }
    const locked = await h.post('/email-otp/verify-email', { email, otp: code }, { cookie });
    expect(locked.status).toBe(403);
  });

  it('le code expire au bout de 10 minutes', async () => {
    const email = newEmail();
    const { signIn } = await signUp(email);
    const { rows } = await h.db.admin.query<{ minutes: number }>(
      `select round(extract(epoch from ("expiresAt" - "createdAt")) / 60)::int as minutes
         from auth.verification where identifier like $1`,
      [`%${email}%`],
    );
    expect(rows[0]?.minutes).toBe(10);
    await h.db.admin.query(
      `update auth.verification set "expiresAt" = now() - interval '1 second' where identifier like $1`,
      [`%${email}%`],
    );
    const reply = await h.post(
      '/email-otp/verify-email',
      { email, otp: h.lastCode(email) },
      { cookie: signIn.cookie },
    );
    expect(reply.status).toBe(400);
  });

  it("renvoi du code : une fois par minute et par adresse, même en changeant d'IP", async () => {
    const email = newEmail();
    const { signIn } = await signUp(email); // le premier code est déjà parti
    const cookie = signIn.cookie;
    const again = await h.post(
      '/email-otp/send-verification-otp',
      { email, type: 'email-verification' },
      { cookie, ip: newIp() },
    );
    expect(again.status).toBe(429);
    // Une minute plus tard (fenêtre reculée en base), le renvoi passe.
    await h.db.admin.query(
      `update auth."rateLimit" set "lastRequest" = "lastRequest" - 61000 where key like 'address:%'`,
    );
    const later = await h.post(
      '/email-otp/send-verification-otp',
      { email, type: 'email-verification' },
      { cookie, ip: newIp() },
    );
    expect(later.status).toBe(200);
  });

  it('limite par IP : une même IP ne demande pas des dizaines de codes', async () => {
    const ip = newIp();
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const email = newEmail();
      await h.post('/sign-up/email', { email, password: PASSWORD, name: '' });
      const signIn = await h.post('/sign-in/email', { email, password: PASSWORD });
      const reply = await h.post(
        '/email-otp/send-verification-otp',
        { email, type: 'email-verification' },
        { ip, cookie: signIn.cookie },
      );
      statuses.push(reply.status);
    }
    expect(statuses.slice(0, 3)).toEqual([200, 200, 200]);
    expect(statuses.slice(3)).toEqual([429, 429]);
  });

  it('limite par adresse sur les essais de code, même réparties sur plusieurs IP', async () => {
    const email = newEmail();
    const { signIn } = await signUp(email);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const reply = await h.post(
        '/email-otp/verify-email',
        { email, otp: '999999' },
        { cookie: signIn.cookie, ip: newIp() },
      );
      statuses.push(reply.status);
    }
    expect(statuses.at(-1)).toBe(429);
    expect(statuses.filter((s) => s === 429)).toHaveLength(1);
  });

  it('inscription : même réponse qu’un compte existe ou non, et le mot de passe existant ne change pas', async () => {
    const existing = newEmail();
    await signUp(existing);
    const fresh = newEmail();
    const forNew = await h.post('/sign-up/email', { email: fresh, password: PASSWORD, name: '' });
    const forExisting = await h.post('/sign-up/email', {
      email: existing,
      password: 'autre-mot-de-passe-9',
      name: '',
    });
    const shape = (r: typeof forNew) => {
      const body = r.body as { token: unknown; user: Record<string, unknown> };
      return {
        status: r.status,
        cookie: r.cookie,
        token: body.token,
        keys: Object.keys(body.user).sort(),
        verified: body.user.emailVerified,
      };
    };
    expect(shape(forExisting)).toEqual(shape(forNew));
    const oldPassword = await h.post('/sign-in/email', { email: existing, password: PASSWORD });
    expect(oldPassword.status).toBe(200);
    await h.flush();
    // La vraie propriétaire est prévenue ; aucun code ne part vers elle.
    const toOwner = h.emails.filter((e) => e.to === existing).map((e) => e.subject);
    expect(toOwner.at(-1)).toBe('Quelqu’un a voulu créer un compte avec ton adresse');
  });

  it('connexion : même erreur pour une adresse inconnue et pour un mauvais mot de passe', async () => {
    const email = newEmail();
    await signUp(email);
    const wrongPassword = await h.post('/sign-in/email', { email, password: 'pas-le-bon-1' });
    const unknown = await h.post('/sign-in/email', { email: newEmail(), password: 'pas-le-bon-1' });
    expect(wrongPassword.status).toBe(unknown.status);
    expect(wrongPassword.body).toEqual(unknown.body);
  });

  it('connexion : 10 essais par adresse sur 15 minutes, quelle que soit l’IP', async () => {
    const email = newEmail();
    await signUp(email);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++)
      statuses.push(
        (await h.post('/sign-in/email', { email, password: 'faux-mot-de-passe' })).status,
      );
    expect(statuses.at(-1)).toBe(429);
  });

  it('mot de passe oublié : même réponse qu’un compte existe ou non ; le code change le mot de passe', async () => {
    const email = newEmail();
    await signUp(email);
    const before = h.emails.length;
    const known = await h.post('/email-otp/request-password-reset', { email });
    const unknownEmail = newEmail();
    const unknown = await h.post('/email-otp/request-password-reset', { email: unknownEmail });
    expect({ s: known.status, b: known.body }).toEqual({ s: unknown.status, b: unknown.body });
    await h.flush();
    expect(h.emails.slice(before).map((e) => e.to)).toEqual([email]);
    const reset = await h.post('/email-otp/reset-password', {
      email,
      otp: h.lastCode(email),
      password: 'nouveau-mot-de-passe-2',
    });
    expect(reset.status).toBe(200);
    expect(
      (await h.post('/sign-in/email', { email, password: 'nouveau-mot-de-passe-2' })).status,
    ).toBe(200);
    // Un code pour une adresse sans compte échoue comme un mauvais code.
    const ghost = await h.post('/email-otp/reset-password', {
      email: unknownEmail,
      otp: '123456',
      password: 'nouveau-mot-de-passe-2',
    });
    const bad = await h.post('/email-otp/reset-password', {
      email,
      otp: '123456',
      password: 'nouveau-mot-de-passe-2',
    });
    expect(ghost.status).toBe(bad.status);
  });

  /** Mot de passe oublié de bout en bout : demande, code reçu, nouveau mot de passe. */
  async function resetPassword(email: string, password: string, ip = newIp()) {
    const asked = await h.post('/email-otp/request-password-reset', { email }, { ip });
    await h.flush();
    const reset = await h.post(
      '/email-otp/reset-password',
      { email, otp: h.lastCode(email), password },
      { ip },
    );
    return { asked, reset };
  }

  const userRow = async (email: string) =>
    (
      await h.pool.query<{ emailVerified: boolean; workspaceReviewRequired: boolean }>(
        'select "emailVerified", "workspaceReviewRequired" from "user" where email = $1',
        [email],
      )
    ).rows[0];

  it('inscription sur une adresse prise : la connexion qui suit échoue exactement comme un mauvais mot de passe', async () => {
    const taken = newEmail();
    await signUp(taken);
    const { signUpReply, signIn } = await signUp(taken, 'un-autre-mot-de-passe');
    expect(signUpReply.status).toBe(200);
    const wrong = await h.post('/sign-in/email', { email: taken, password: 'encore-un-autre-1' });
    expect({ s: signIn.status, b: signIn.body }).toEqual({ s: wrong.status, b: wrong.body });
  });

  it('mot de passe oublié réussi : toutes les sessions ouvertes avant sont refusées après', async () => {
    const email = newEmail();
    const { signIn } = await signUp(email);
    const second = await h.post('/sign-in/email', { email, password: PASSWORD });
    for (const cookie of [signIn.cookie, second.cookie]) {
      expect(await getSessionUser(h.auth, new Headers({ cookie: cookie ?? '' }))).not.toBeNull();
    }
    const { reset } = await resetPassword(email, 'nouveau-mot-de-passe-3');
    expect(reset.status).toBe(200);
    for (const cookie of [signIn.cookie, second.cookie]) {
      expect(await getSessionUser(h.auth, new Headers({ cookie: cookie ?? '' }))).toBeNull();
      expect((await h.get('/get-session', { cookie })).body).toBeNull();
    }
    const { rows } = await h.pool.query(
      'select 1 from "session" s join "user" u on u.id = s."userId" where u.email = $1',
      [email],
    );
    expect(rows).toHaveLength(0);
  });

  it('mot de passe oublié sur une adresse jamais confirmée, sans boutique : adresse confirmée, aucune marque', async () => {
    const email = newEmail();
    await signUp(email);
    expect(await userRow(email)).toEqual({ emailVerified: false, workspaceReviewRequired: false });
    await resetPassword(email, 'nouveau-mot-de-passe-4');
    // La marque n'est posée que pour une boutique avec données (test des services de boutique).
    expect(await userRow(email)).toEqual({ emailVerified: true, workspaceReviewRequired: false });
  });

  it('mot de passe oublié sur une adresse déjà confirmée : oubli normal, aucune marque', async () => {
    const email = newEmail();
    const { signIn } = await signUp(email);
    await h.post(
      '/email-otp/verify-email',
      { email, otp: h.lastCode(email) },
      { cookie: signIn.cookie },
    );
    expect(await userRow(email)).toEqual({ emailVerified: true, workspaceReviewRequired: false });
    await resetPassword(email, 'nouveau-mot-de-passe-5');
    expect(await userRow(email)).toEqual({ emailVerified: true, workspaceReviewRequired: false });
  });

  it('connexion bloquée par un tiers : mot de passe oublié reste possible et remet le compteur à zéro', async () => {
    const email = newEmail();
    await signUp(email);
    // Un tiers épuise les 10 essais de l'adresse, depuis plusieurs IP.
    for (let i = 0; i < 10; i++) {
      await h.post('/sign-in/email', { email, password: 'au-hasard-123' }, { ip: newIp() });
    }
    const sellerIp = newIp();
    const blocked = await h.post('/sign-in/email', { email, password: PASSWORD }, { ip: sellerIp });
    expect(blocked.status).toBe(429);

    const { asked, reset } = await resetPassword(email, 'nouveau-mot-de-passe-6', sellerIp);
    expect(asked.status).toBe(200);
    expect(reset.status).toBe(200);
    const entered = await h.post(
      '/sign-in/email',
      { email, password: 'nouveau-mot-de-passe-6' },
      { ip: sellerIp },
    );
    expect(entered.status).toBe(200);
    // Le compteur est bien reparti de zéro : encore 9 erreurs possibles avant un nouveau blocage.
    for (let i = 0; i < 9; i++) {
      const wrong = await h.post('/sign-in/email', { email, password: 'au-hasard-123' });
      expect(wrong.status).toBe(401);
    }
  });

  it('seuls les chemins prévus sont servis ; les autres répondent 404', async () => {
    for (const path of [
      '/sign-in/email-otp',
      '/request-password-reset',
      '/verify-email',
      '/delete-user',
      '/list-sessions',
      '/ok',
    ]) {
      const reply = await h.post(path, { email: newEmail() });
      expect(reply.status, path).toBe(404);
    }
  });

  it('une requête venue d’une autre origine est refusée', async () => {
    const response = await h.auth.handler(
      new Request('http://localhost:3000/api/auth/sign-in/email', {
        method: 'POST',
        headers: {
          origin: 'https://pirate.test',
          'content-type': 'application/json',
          cookie: 'lm.session_token=x',
        },
        body: JSON.stringify({ email: newEmail(), password: PASSWORD }),
      }),
    );
    expect(response.status).toBe(403);
  });

  it('Better Auth n’écrit rien dans la console : tout passe par notre journal', async () => {
    const spies = (['error', 'warn', 'log', 'info'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    try {
      const email = newEmail();
      const ip = newIp();
      await h.post('/sign-in/email', { email, password: 'mauvais-mot-de-passe' }, { ip });
      for (let i = 0; i < 4; i++) {
        await h.post(
          '/email-otp/send-verification-otp',
          { email, type: 'email-verification' },
          { ip },
        );
      }
      await h.post('/email-otp/verify-email', { email, otp: '000000' }, { ip });
      const foreign = await h.auth.handler(
        new Request('http://localhost:3000/api/auth/sign-in/email', {
          method: 'POST',
          headers: {
            origin: 'https://pirate.test',
            'content-type': 'application/json',
            cookie: 'lm.session_token=x',
          },
          body: JSON.stringify({ email, password: PASSWORD }),
        }),
      );
      expect(foreign.status).toBe(403);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it('le journal ne contient aucune adresse e-mail ni aucun code', async () => {
    const existing = newEmail();
    await signUp(existing);
    await h.post('/sign-up/email', { email: existing, password: PASSWORD, name: '' });
    const all = h.logs.join('\n');
    expect(all).not.toMatch(/@exemple\.test/);
    for (const mail of h.emails) {
      const code = /Ton code : (\d{6})/.exec(mail.text)?.[1];
      if (code) expect(all).not.toContain(code);
    }
  });
});

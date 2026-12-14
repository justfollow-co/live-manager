/**
 * Comptes (décisions du 14/12/2026) : entrée immédiate, code à 6 chiffres haché, 10 minutes, 5 essais, renvoi
 * une fois par minute, limites par adresse et par IP, réponses identiques qu'une adresse ait un compte ou non.
 */
import { createHash } from 'node:crypto';
import { getMigrations } from 'better-auth/db/migration';
import { beforeAll, expect, it, vi } from 'vitest';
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
        { ip },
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
    expect(() => requireVerifiedEmail(user ?? { userId: '', emailVerified: false })).toThrow(
      /non confirmée/,
    );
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
    expect(() => requireVerifiedEmail(user ?? { userId: '', emailVerified: false })).not.toThrow();
  });

  it(`${OTP.allowedAttempts} essais par code, puis même le bon code est refusé`, async () => {
    const email = newEmail();
    await signUp(email);
    const code = h.lastCode(email);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < OTP.allowedAttempts; i++) {
      const reply = await h.post('/email-otp/verify-email', { email, otp: wrong });
      expect(reply.status, `essai ${i + 1}`).toBe(400);
    }
    const locked = await h.post('/email-otp/verify-email', { email, otp: code });
    expect(locked.status).toBe(403);
  });

  it('le code expire au bout de 10 minutes', async () => {
    const email = newEmail();
    await signUp(email);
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
    const reply = await h.post('/email-otp/verify-email', { email, otp: h.lastCode(email) });
    expect(reply.status).toBe(400);
  });

  it("renvoi du code : une fois par minute et par adresse, même en changeant d'IP", async () => {
    const email = newEmail();
    await signUp(email); // le premier code est déjà parti
    const again = await h.post('/email-otp/send-verification-otp', {
      email,
      type: 'email-verification',
    });
    expect(again.status).toBe(429);
    // Une minute plus tard (fenêtre reculée en base), le renvoi passe.
    await h.db.admin.query(
      `update auth."rateLimit" set "lastRequest" = "lastRequest" - 61000 where key like 'address:%'`,
    );
    const later = await h.post('/email-otp/send-verification-otp', {
      email,
      type: 'email-verification',
    });
    expect(later.status).toBe(200);
  });

  it('limite par IP : une même IP ne vise pas des dizaines d’adresses', async () => {
    const ip = newIp();
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const reply = await h.post(
        '/email-otp/send-verification-otp',
        { email: newEmail(), type: 'email-verification' },
        { ip },
      );
      statuses.push(reply.status);
    }
    expect(statuses.slice(0, 3)).toEqual([200, 200, 200]);
    expect(statuses.slice(3)).toEqual([429, 429]);
  });

  it('limite par adresse sur les essais de code, même réparties sur plusieurs IP', async () => {
    const email = newEmail();
    await signUp(email);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      statuses.push((await h.post('/email-otp/verify-email', { email, otp: '999999' })).status);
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

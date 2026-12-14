/**
 * Services de boutique de bout en bout, par l'API /api/v1, sur la vraie base (lm_app, RLS) :
 * démarrage en trois questions, réglages, canaux, vérification de l'origine, clé de plateforme, et l'écran
 * « Une boutique existe déjà sur ce compte » (décision A du 14/12/2026, cas c et d).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { channelAdapters } from '@live-manager/core';
import { describeDb } from '@live-manager/db/testing';
import { seedWorkspace } from '@live-manager/db/testing/seed';
import { EmailNotVerifiedError, getSessionUser, type SessionUser } from '../src/auth/account';
import { API_V1_ROUTES } from '../src/api/v1';
import { RESET_LINK_PATH } from '../src/auth/reset-link';
import { storeChannelKey } from '../src/workspace/connection';
import { DATA_TABLES, NOT_DATA_TABLES } from '../src/workspace/tables';
import { enter, newEmail, newIp, useAuth, type AuthHarness } from './auth-harness';

const firstChannel = channelAdapters[0]?.id ?? '';
const connectable = channelAdapters.find((a) => a.api)?.id ?? '';
const fileOnly = channelAdapters.find((a) => !a.api)?.id ?? '';

describe('canaux du registre', () => {
  it('le registre a au moins un canal par clé et un canal par fichier (sinon ces tests ne prouvent rien)', () => {
    expect(connectable).not.toBe('');
    expect(fileOnly).not.toBe('');
  });
});

describeDb('boutique', () => {
  const getHarness = useAuth();
  let h: AuthHarness;
  beforeAll(() => {
    h = getHarness();
  });

  const actorOf = async (cookie: string): Promise<SessionUser> => {
    const user = await getSessionUser(h.auth, new Headers({ cookie }));
    if (!user) throw new Error('session absente');
    return user;
  };

  /** Un compte au bout du démarrage. */
  async function readyAccount(email = newEmail()) {
    const account = await enter(h, email);
    const { cookie } = account;
    expect(
      (
        await h.api(
          'POST',
          '/workspace',
          { name: 'Ma boutique', timezone: 'Europe/Paris' },
          { cookie },
        )
      ).status,
    ).toBe(201);
    await h.api('POST', '/onboarding/channels', { channels: [firstChannel] }, { cookie });
    await h.api(
      'POST',
      '/onboarding/vat',
      { vatRegistered: true, purchasePricesIncludeVat: false },
      { cookie },
    );
    return account;
  }

  const workspaceOf = async (email: string) =>
    (
      await h.db.admin.query<{ id: string; user_id: string }>(
        `select w.id, u.id as user_id from workspaces w join auth."user" u on u.id = w.owner_id where u.email = $1`,
        [email],
      )
    ).rows[0];

  const rowsOf = async (workspaceId: string) => {
    const counts: Record<string, number> = {};
    for (const t of [...DATA_TABLES, ...NOT_DATA_TABLES].filter((t) => t !== 'profiles')) {
      const column = t === 'workspaces' ? 'id' : 'workspace_id';
      const { rows } = await h.db.admin.query<{ n: number }>(
        `select count(*)::int as n from public.${t} where ${column} = $1`,
        [workspaceId],
      );
      counts[t] = rows[0]?.n ?? -1;
    }
    return counts;
  };

  async function resetPassword(email: string, password: string) {
    const ip = newIp();
    await h.post('/email-otp/request-password-reset', { email }, { ip });
    await h.flush();
    const reset = await h.post(
      '/email-otp/reset-password',
      { email, otp: h.lastCode(email), password },
      { ip },
    );
    expect(reset.status).toBe(200);
    return (await h.post('/sign-in/email', { email, password }, { ip })).cookie ?? '';
  }

  it('chaque table publique est rangée : données de la boutique ou non', async () => {
    const { rows } = await h.db.admin.query<{ name: string }>(
      "select tablename as name from pg_tables where schemaname = 'public' order by 1",
    );
    expect(rows).toHaveLength(26);
    expect([...DATA_TABLES, ...NOT_DATA_TABLES].sort()).toEqual(rows.map((r) => r.name));
  });

  it('démarrage en trois questions, qui reprend où on s’est arrêté', async () => {
    expect((await h.api('GET', '/account')).status).toBe(401);
    const { cookie } = await enter(h);
    const state = async () =>
      ((await h.api('GET', '/account', undefined, { cookie })).body as { state: unknown }).state;
    expect(await state()).toEqual({ kind: 'onboarding', step: 'name' });
    expect((await h.api('GET', '/workspace', undefined, { cookie })).body).toMatchObject({
      error: { code: 'workspace_missing' },
    });

    const created = await h.api(
      'POST',
      '/workspace',
      { name: '  Ma boutique ', timezone: 'Europe/Paris' },
      { cookie },
    );
    expect(created.status).toBe(201);
    expect(await state()).toEqual({ kind: 'onboarding', step: 'channels' });
    const again = await h.api(
      'POST',
      '/workspace',
      { name: 'Autre', timezone: 'Europe/Paris' },
      { cookie },
    );
    expect(again).toMatchObject({ status: 409, body: { error: { code: 'workspace_exists' } } });

    const early = await h.api(
      'POST',
      '/onboarding/vat',
      { vatRegistered: true, purchasePricesIncludeVat: true },
      { cookie },
    );
    expect(early).toMatchObject({ status: 409, body: { error: { code: 'onboarding_order' } } });

    await h.api('POST', '/onboarding/channels', { channels: [firstChannel] }, { cookie });
    expect(await state()).toEqual({ kind: 'onboarding', step: 'vat' });
    const channels = (await h.api('GET', '/channels', undefined, { cookie })).body as {
      channel: string;
      enabled: boolean;
      manualFeeRateBp: number | null;
    }[];
    expect(channels.map((c) => c.channel)).toEqual(channelAdapters.map((a) => a.id));
    expect(channels.find((c) => c.channel === firstChannel)).toMatchObject({
      enabled: true,
      manualFeeRateBp: null,
    });

    const vat = await h.api(
      'POST',
      '/onboarding/vat',
      { vatRegistered: false, purchasePricesIncludeVat: true },
      { cookie },
    );
    expect(vat.body).toMatchObject({
      name: 'Ma boutique',
      vatRegistered: false,
      purchasePricesIncludeVat: true,
      onboardingStep: 'done',
      currency: 'EUR',
      timezone: 'Europe/Paris',
    });
    expect(await state()).toEqual({ kind: 'ready' });
  });

  it('réglages et canaux : modifiables, entrées vérifiées', async () => {
    const { cookie } = await readyAccount();
    const patched = await h.api(
      'PATCH',
      '/workspace',
      { name: 'Nouveau nom', vatRateBp: 550 },
      { cookie },
    );
    expect(patched.body).toMatchObject({ name: 'Nouveau nom', vatRateBp: 550 });
    for (const bad of [
      { name: '   ' },
      { vatRateBp: 20.5 },
      { currency: 'USD' },
      { ownerId: 'x' },
    ]) {
      const reply = await h.api('PATCH', '/workspace', bad, { cookie });
      expect(reply, JSON.stringify(bad)).toMatchObject({
        status: 400,
        body: { error: { code: 'invalid_input' } },
      });
    }
    const fee = await h.api(
      'PUT',
      `/channels/${fileOnly}`,
      { enabled: true, manualFeeRateBp: 1200 },
      { cookie },
    );
    expect(fee.body).toMatchObject({
      channel: fileOnly,
      enabled: true,
      manualFeeRateBp: 1200,
      connectable: false,
    });
    const unknown = await h.api('PUT', '/channels/canal_inconnu', { enabled: true }, { cookie });
    expect(unknown).toMatchObject({ status: 400, body: { error: { code: 'unknown_channel' } } });
  });

  it('routes qui modifient : refusées sans l’origine de l’application', async () => {
    const { cookie } = await readyAccount();
    const body = { name: 'Piratée' };
    for (const o of [
      { origin: 'https://pirate.test' },
      { origin: null },
      { origin: null, referer: 'https://pirate.test/x' },
    ]) {
      const reply = await h.api('PATCH', '/workspace', body, { cookie, ...o });
      expect(reply, JSON.stringify(o)).toMatchObject({
        status: 403,
        body: { error: { code: 'forbidden_origin' } },
      });
    }
    const viaReferer = await h.api(
      'PATCH',
      '/workspace',
      { name: 'OK' },
      { cookie, origin: null, referer: 'http://localhost:3000/reglages' },
    );
    expect(viaReferer.status).toBe(200);
    // Les lectures n'en ont pas besoin.
    expect((await h.api('GET', '/workspace', undefined, { cookie, origin: null })).status).toBe(
      200,
    );
  });

  /** Un exemple par route de la liste fermée, avec un corps valide pour les écritures. */
  const EXAMPLES: { method: string; path: string; body?: unknown }[] = [
    { method: 'GET', path: '/account' },
    { method: 'POST', path: '/workspace', body: { name: 'X', timezone: 'Europe/Paris' } },
    { method: 'GET', path: '/workspace' },
    { method: 'PATCH', path: '/workspace', body: { name: 'X' } },
    { method: 'POST', path: '/workspace/review', body: { decision: 'keep' } },
    { method: 'POST', path: '/onboarding/channels', body: { channels: [firstChannel] } },
    {
      method: 'POST',
      path: '/onboarding/vat',
      body: { vatRegistered: true, purchasePricesIncludeVat: true },
    },
    { method: 'GET', path: '/channels' },
    { method: 'PUT', path: `/channels/${firstChannel}`, body: { enabled: true } },
  ];

  it('les exemples couvrent chaque route de la liste fermée, une fois', () => {
    expect(EXAMPLES).toHaveLength(API_V1_ROUTES.length);
    for (const route of API_V1_ROUTES) {
      const matching = EXAMPLES.filter(
        (e) => e.method === route.method && route.pattern.test(e.path),
      );
      expect(matching, `${route.method} ${route.pattern}`).toHaveLength(1);
    }
  });

  it('chaque route : sans session, 401', async () => {
    for (const { method, path, body } of EXAMPLES) {
      const reply = await h.api(method, path, body);
      expect(reply, `${method} ${path}`).toMatchObject({
        status: 401,
        body: { error: { code: 'unauthenticated' } },
      });
    }
  });

  it('chaque route qui modifie : autre origine ou origine absente, 403, avec ou sans session', async () => {
    const { cookie } = await readyAccount();
    const writes = EXAMPLES.filter((e) => e.method !== 'GET');
    expect(writes).toHaveLength(6);
    for (const { method, path, body } of writes) {
      for (const o of [{ origin: 'https://pirate.test' }, { origin: null }]) {
        for (const c of [cookie, null]) {
          const reply = await h.api(method, path, body, { ...o, cookie: c });
          expect(reply, `${method} ${path} ${JSON.stringify(o)}`).toMatchObject({
            status: 403,
            body: { error: { code: 'forbidden_origin' } },
          });
        }
      }
    }
    // Rien n'a changé.
    expect((await h.api('GET', '/workspace', undefined, { cookie })).body).toMatchObject({
      name: 'Ma boutique',
    });
  });

  it('lien de réinitialisation : refusé depuis une autre origine', async () => {
    const reply = await h.post(
      RESET_LINK_PATH,
      { token: 'a'.repeat(43), newPassword: 'mot-de-passe-1' },
      { origin: 'https://pirate.test', cookie: 'lm.session_token=x' },
    );
    expect(reply.status).toBe(403);
  });

  it('liste fermée de routes ; erreurs normalisées sans détail interne', async () => {
    const { cookie } = await readyAccount();
    expect((await h.api('GET', '/inconnue', undefined, { cookie })).status).toBe(404);
    expect((await h.api('DELETE', '/workspace', undefined, { cookie })).status).toBe(405);
    const notJson = await h.api('PATCH', '/workspace', undefined, { cookie });
    expect(notJson).toMatchObject({ status: 400, body: { error: { code: 'invalid_input' } } });
  });

  describe('clé de plateforme', () => {
    const secret = 'wn_pat_tk_cle_de_test_0123456789';

    it('refusée sur un compte dont l’adresse n’est pas confirmée — par le service et par la base', async () => {
      const { cookie } = await readyAccount();
      const actor = await actorOf(cookie);
      expect(actor.emailVerified).toBe(false);
      await expect(storeChannelKey(h.deps, actor, connectable, { secret })).rejects.toThrow(
        EmailNotVerifiedError,
      );
      // Même en trompant le service, la base refuse.
      await expect(
        storeChannelKey(h.deps, { ...actor, emailVerified: true }, connectable, { secret }),
      ).rejects.toMatchObject({ code: '42501' });
      const { rows } = await h.db.admin.query(
        'select 1 from channel_connections where created_by = $1',
        [actor.userId],
      );
      expect(rows).toHaveLength(0);
    });

    it('adresse confirmée : enregistrée chiffrée, jamais renvoyée ni journalisée', async () => {
      const { cookie, email } = await readyAccount();
      await h.post(
        '/email-otp/send-verification-otp',
        { email, type: 'email-verification' },
        { cookie },
      );
      await h.flush();
      await h.post('/email-otp/verify-email', { email, otp: h.lastCode(email) }, { cookie });
      const actor = await actorOf(cookie);
      const result = await storeChannelKey(h.deps, actor, connectable, { secret });
      expect(JSON.stringify(result)).not.toContain('wn_pat_tk_');
      expect(result).toEqual({ channel: connectable, status: 'active', last4: '6789' });

      const { rows } = await h.db.admin.query<{
        id: string;
        secret_ciphertext: Buffer;
        secret_key_id: string;
      }>(
        'select id, secret_ciphertext, secret_key_id from channel_connections where created_by = $1',
        [actor.userId],
      );
      const row = rows[0];
      expect(row?.secret_ciphertext.toString('latin1')).not.toContain('wn_pat_tk_');
      expect(
        h.deps.box
          .open(
            {
              ciphertext: row?.secret_ciphertext ?? Buffer.alloc(0),
              keyId: row?.secret_key_id ?? '',
            },
            'channel_connection',
            row?.id ?? '',
          )
          .toString(),
      ).toBe(secret);

      const listed = await h.api('GET', '/channels', undefined, { cookie });
      expect(JSON.stringify(listed.body)).not.toContain('wn_pat_tk_');
      expect(listed.body).toContainEqual(
        expect.objectContaining({
          channel: connectable,
          connection: { status: 'active', last4: '6789' },
        }),
      );
      expect(h.logs.join('\n')).not.toContain('wn_pat_tk_');

      // L'application ne peut pas relire le chiffré.
      const read = h.deps.db
        .selectFrom('channel_connections')
        .select('secret_ciphertext')
        .execute();
      await expect(read).rejects.toMatchObject({ code: '42501' });
    });

    it('un canal sans entrée par API n’accepte pas de clé', async () => {
      const { cookie, email } = await readyAccount();
      await h.post(
        '/email-otp/send-verification-otp',
        { email, type: 'email-verification' },
        { cookie },
      );
      await h.flush();
      await h.post('/email-otp/verify-email', { email, otp: h.lastCode(email) }, { cookie });
      await expect(
        storeChannelKey(h.deps, await actorOf(cookie), fileOnly, { secret }),
      ).rejects.toMatchObject({ code: 'channel_not_connectable' });
    });
  });

  describe('« Une boutique existe déjà sur ce compte »', () => {
    /** Un inconnu crée un compte avec l'adresse, fait le démarrage et importe des données. */
    async function strangerWithData(withData = true) {
      const stranger = await readyAccount();
      const ws = await workspaceOf(stranger.email);
      if (!ws) throw new Error('boutique absente');
      if (withData) await seedWorkspace(h.db, ws.id, ws.user_id);
      return { ...stranger, workspaceId: ws.id };
    }

    it('cas c : écran de choix, et aucun autre écran ni route avant le choix', async () => {
      const stranger = await strangerWithData();
      const ownerCookie = await resetPassword(stranger.email, 'mot-de-passe-de-la-proprietaire');

      // L'ancienne session de l'inconnu est refusée.
      expect((await h.api('GET', '/account', undefined, { cookie: stranger.cookie })).status).toBe(
        401,
      );

      const account = await h.api('GET', '/account', undefined, { cookie: ownerCookie });
      const { rows } = await h.db.admin.query<{ created_at: Date }>(
        'select created_at from workspaces where id = $1',
        [stranger.workspaceId],
      );
      expect(account.body).toEqual({
        email: stranger.email,
        emailVerified: true,
        state: {
          kind: 'review',
          workspaceCreatedAt: rows[0]?.created_at.toISOString(),
          timezone: 'Europe/Paris',
        },
      });
      const blocked = [
        await h.api('GET', '/workspace', undefined, { cookie: ownerCookie }),
        await h.api('PATCH', '/workspace', { name: 'x' }, { cookie: ownerCookie }),
        await h.api('GET', '/channels', undefined, { cookie: ownerCookie }),
        await h.api(
          'PUT',
          `/channels/${firstChannel}`,
          { enabled: false },
          { cookie: ownerCookie },
        ),
        await h.api(
          'POST',
          '/onboarding/channels',
          { channels: [firstChannel] },
          { cookie: ownerCookie },
        ),
        await h.api(
          'POST',
          '/workspace',
          { name: 'x', timezone: 'Europe/Paris' },
          { cookie: ownerCookie },
        ),
      ];
      for (const reply of blocked) {
        expect(reply).toMatchObject({
          status: 409,
          body: { error: { code: 'workspace_review_required' } },
        });
      }
      await expect(
        storeChannelKey(h.deps, await actorOf(ownerCookie), connectable, {
          secret: 'wn_pat_tk_x_123456',
        }),
      ).rejects.toMatchObject({ code: 'workspace_review_required' });
    });

    it('cas c, « Je repars de zéro » : aucune ligne de l’ancienne boutique ne reste, puis démarrage', async () => {
      const stranger = await strangerWithData();
      const other = await strangerWithData();
      const otherBefore = await rowsOf(other.workspaceId);
      const before = await rowsOf(stranger.workspaceId);
      for (const t of DATA_TABLES) expect(before[t], t).toBeGreaterThan(0);

      const ownerCookie = await resetPassword(stranger.email, 'mot-de-passe-de-la-proprietaire');
      const decided = await h.api(
        'POST',
        '/workspace/review',
        { decision: 'restart' },
        { cookie: ownerCookie },
      );
      expect(decided.body).toEqual({ kind: 'onboarding', step: 'name' });

      const after = await rowsOf(stranger.workspaceId);
      for (const [t, n] of Object.entries(after)) expect(n, t).toBe(0);
      expect(await rowsOf(other.workspaceId)).toEqual(otherBefore);

      // La boutique vide naît à la première question ; l'écran ne revient pas.
      expect(
        (
          await h.api(
            'POST',
            '/workspace',
            { name: 'La mienne', timezone: 'Europe/Paris' },
            { cookie: ownerCookie },
          )
        ).status,
      ).toBe(201);
      expect(
        (
          (await h.api('GET', '/account', undefined, { cookie: ownerCookie })).body as {
            state: unknown;
          }
        ).state,
      ).toEqual({ kind: 'onboarding', step: 'channels' });
      const again = await h.api(
        'POST',
        '/workspace/review',
        { decision: 'keep' },
        { cookie: ownerCookie },
      );
      expect(again.status).toBe(404);
    });

    it('cas c, « C’est la mienne, je la garde » : les données restent, l’écran ne revient plus', async () => {
      const stranger = await strangerWithData();
      const before = await rowsOf(stranger.workspaceId);
      const ownerCookie = await resetPassword(stranger.email, 'mot-de-passe-de-la-proprietaire');
      const decided = await h.api(
        'POST',
        '/workspace/review',
        { decision: 'keep' },
        { cookie: ownerCookie },
      );
      expect(decided.body).toEqual({ kind: 'ready' });
      expect(await rowsOf(stranger.workspaceId)).toEqual(before);
      expect((await h.api('GET', '/workspace', undefined, { cookie: ownerCookie })).status).toBe(
        200,
      );
      const { rows } = await h.pool.query(
        'select "workspaceReviewRequired" as r from "user" where email = $1',
        [stranger.email],
      );
      expect(rows[0]).toEqual({ r: false });
    });

    it('cas c sans données : la boutique de démarrage est effacée sans rien demander, retour à la question 1', async () => {
      // L'inconnu a fait le démarrage (TVA, prix HT/TTC) sans rien importer.
      const stranger = await strangerWithData(false);
      expect((await rowsOf(stranger.workspaceId)).workspaces).toBe(1);
      const ownerCookie = await resetPassword(stranger.email, 'mot-de-passe-de-la-proprietaire');
      // Effacée dès la réinitialisation, avant même la première requête de la propriétaire.
      for (const [t, n] of Object.entries(await rowsOf(stranger.workspaceId))) expect(n, t).toBe(0);
      const account = await h.api('GET', '/account', undefined, { cookie: ownerCookie });
      expect(account.body).toEqual({
        email: stranger.email,
        emailVerified: true,
        state: { kind: 'onboarding', step: 'name' },
      });
      const { rows } = await h.pool.query(
        'select "workspaceReviewRequired" as r from "user" where email = $1',
        [stranger.email],
      );
      expect(rows[0]).toEqual({ r: false });
    });

    it('cas c par le lien de l’e-mail : mêmes règles que le code (écran de choix)', async () => {
      const stranger = await strangerWithData();
      await h.post('/email-otp/request-password-reset', { email: stranger.email }, { ip: newIp() });
      await h.flush();
      const mail = [...h.emails].reverse().find((e) => e.to === stranger.email);
      const token = /#jeton=([A-Za-z0-9_-]+)/.exec(mail?.text ?? '')?.[1] ?? '';
      const used = await h.post(RESET_LINK_PATH, {
        token,
        newPassword: 'mot-de-passe-de-la-proprietaire',
      });
      expect(used.status).toBe(200);
      expect((await h.api('GET', '/account', undefined, { cookie: stranger.cookie })).status).toBe(
        401,
      );
      const ownerCookie =
        (
          await h.post('/sign-in/email', {
            email: stranger.email,
            password: 'mot-de-passe-de-la-proprietaire',
          })
        ).cookie ?? '';
      const account = await h.api('GET', '/account', undefined, { cookie: ownerCookie });
      expect(account.body).toMatchObject({ emailVerified: true, state: { kind: 'review' } });
    });

    it('cas d : adresse déjà confirmée, oubli de mot de passe normal, jamais d’écran de choix', async () => {
      const seller = await strangerWithData();
      await h.post(
        '/email-otp/send-verification-otp',
        { email: seller.email, type: 'email-verification' },
        { cookie: seller.cookie },
      );
      await h.flush();
      await h.post(
        '/email-otp/verify-email',
        { email: seller.email, otp: h.lastCode(seller.email) },
        { cookie: seller.cookie },
      );
      const cookie = await resetPassword(seller.email, 'nouveau-mot-de-passe-7');
      const account = await h.api('GET', '/account', undefined, { cookie });
      expect(account.body).toEqual({
        email: seller.email,
        emailVerified: true,
        state: { kind: 'ready' },
      });
      expect(
        (await h.api('POST', '/workspace/review', { decision: 'restart' }, { cookie })).status,
      ).toBe(404);
      expect((await rowsOf(seller.workspaceId)).imports).toBeGreaterThan(0);
    });
  });
});

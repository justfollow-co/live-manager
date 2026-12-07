import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analyze';
import { liveReports } from '../src/engine/lives';
import { buildOrders } from '../src/engine/orders';
import { buildSessions } from '../src/engine/sessions';
import { catalog, fixtureData, shopSettings } from './helpers';
import { at, line, testAdapter, TZ } from './factory';

describe('analyse complète du jeu de test', () => {
  it('enchaîne tout le moteur, avec le résultat de référence', async () => {
    const { merged } = await fixtureData();
    const a = analyze(merged, shopSettings, catalog);
    expect(a.finance.all.netResultCents).toBe(436_997);
    expect(a.lives.lives).toHaveLength(5);
    expect(a.liveResults).toHaveLength(5);
    expect(a.insights).toHaveLength(5);
    expect(a.listings).toHaveLength(94);
    expect(a.articles).toHaveLength(94);
    expect(a.stock.length).toBeGreaterThan(0);
    // chaque live a un résultat : le canal a un taux de reversement constaté
    for (const r of a.liveResults) expect(r.resultCents).not.toBeNull();
    // la publicité saisie (650 €) est entièrement répartie entre les lives qu'elle couvre
    const ads = a.liveResults.reduce((s, r) => s + (r.adsShareCents ?? 0), 0);
    expect(ads).toBe(65_000);
  });
});

describe('sessions fournies par le canal (docs/03 §12.1)', () => {
  const provided = {
    ...testAdapter,
    capabilities: { ...testAdapter.capabilities, sessions: 'provided' as const },
  };

  it('les commandes sont rattachées par l’identifiant du live, la fin manquante est la dernière commande', () => {
    const lines = [
      line({ createdAt: at('2026-11-17 20:10'), providedSessionKey: 'show-1' }),
      line({ createdAt: at('2026-11-17 21:40'), providedSessionKey: 'show-1' }),
      line({ createdAt: at('2026-11-17 20:30') }), // sans live : hors live, même pendant
    ];
    const orders = buildOrders(lines);
    const sessions = buildSessions({
      orders,
      providedSessions: [
        {
          channel: 'test',
          sessionKey: 'show-1',
          title: 'Vide-dressing',
          startsAt: at('2026-11-17 20:00'),
          endsAt: null,
          stats: null,
        },
        {
          channel: 'test',
          sessionKey: 'show-2',
          title: null,
          startsAt: at('2026-11-18 20:00'),
          endsAt: at('2026-11-18 21:00'),
          stats: null,
        },
      ],
      adapters: [provided],
      timeZone: TZ,
    });
    expect(sessions.sessions.map((s) => [s.title, s.source, s.liveDay])).toEqual([
      ['Vide-dressing', 'provided', '2026-11-17'],
      [null, 'provided', '2026-11-18'],
    ]);
    expect(sessions.sessions[0]?.end).toEqual(at('2026-11-17 21:40'));
    const lives = liveReports(orders, sessions, [], [provided], TZ);
    expect(lives.lives[0]?.kpis.ordersPaid).toBe(2);
    expect(lives.offLive.ordersPaid).toBe(1);
  });

  it('un canal qui ne connaît pas les annulations : jamais « connues »', () => {
    const blind = {
      ...testAdapter,
      capabilities: { ...testAdapter.capabilities, hasCancellations: false },
    };
    const orders = buildOrders(
      Array.from({ length: 5 }, (_, i) =>
        line({ createdAt: new Date(at('2026-11-17 20:00').getTime() + i * 60_000) }),
      ),
    );
    const sessions = buildSessions({
      orders,
      providedSessions: [],
      adapters: [blind],
      timeZone: TZ,
    });
    const meta = {
      channel: 'test',
      fileKind: 'test.orders',
      fileName: 'x.csv',
      sha256: '0'.repeat(64),
      generatedAt: null,
      rows: 5,
      orders: 5,
      coversFrom: at('2026-11-17 00:00'),
      coversTo: at('2026-11-18 00:00'),
      isPartial: false,
      hasCancellations: true,
      warnings: [],
    };
    expect(liveReports(orders, sessions, [meta], [blind], TZ).lives[0]?.cancellationsKnown).toBe(
      false,
    );
    expect(
      liveReports(orders, sessions, [meta], [testAdapter], TZ).lives[0]?.cancellationsKnown,
    ).toBe(true);
  });
});

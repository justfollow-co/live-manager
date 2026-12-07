import { describe, expect, it } from 'vitest';
import { liveReports } from '../src/engine/lives';
import type { LiveReport } from '../src/engine/lives';
import { buildOrders } from '../src/engine/orders';
import { buildSessions } from '../src/engine/sessions';
import {
  ALERT_THRESHOLDS,
  channelInsights,
  INSIGHT_THRESHOLDS,
  liveAlerts,
  liveInsights,
} from '../src/insights/rules';
import type { ChannelFinance } from '../src/engine/finance';
import type { OrderLine } from '../src/model/schemas';
import { at, line, testAdapter, TZ } from './factory';

const N = ' ';

function lives(lines: OrderLine[]): LiveReport[] {
  const orders = buildOrders(lines);
  const sessions = buildSessions({
    orders,
    providedSessions: [],
    adapters: [testAdapter],
    timeZone: TZ,
  });
  return liveReports(orders, sessions, [], [testAdapter], TZ).lives;
}

/** `n` commandes toutes les 10 minutes à partir de `start`. */
const burst = (start: string, n: number, over: (i: number) => Partial<OrderLine> = () => ({})) =>
  Array.from({ length: n }, (_, i) =>
    line({ createdAt: new Date(at(start).getTime() + i * 10 * 60_000), ...over(i) }),
  );

describe('constats automatiques (docs/03 §10)', () => {
  it('CA par heure comparé à la moyenne des lives précédents', () => {
    const all = lives([
      ...burst('2026-11-10 20:00', 7, () => ({ buyerKey: 'x' })),
      ...burst('2026-11-11 20:00', 7, () => ({ buyerKey: 'x' })),
      ...burst('2026-11-12 20:00', 7, () => ({ buyerKey: 'x', linePaidCents: 4000 })),
    ]);
    const [a, b, current] = all;
    if (!a || !b || !current) throw new Error('trois lives attendus');
    const texts = liveInsights({
      live: current,
      previous: [a, b],
      missingCostPieces: 0,
      channelHistoryStart: null,
    }).map((i) => i.text);
    // 7 × 40 € en 1 h → 280 €/h ; avant : 140 €/h
    expect(texts).toContain(
      `280${N}€/h : +100${N}% par rapport à ta moyenne des 2 derniers lives.`,
    );
  });

  it('un seul produit fait l’essentiel du chiffre ; record de pièces par commande', () => {
    const before = burst('2026-11-10 20:00', 5, () => ({ buyerKey: 'x' }));
    const now = burst('2026-11-11 20:00', 5, (i) => ({ buyerKey: 'x', qty: i === 0 ? 3 : 1 }));
    const [previous, current] = lives([...before, ...now]);
    if (!previous || !current) throw new Error('deux lives attendus');
    const texts = liveInsights({
      live: current,
      previous: [previous],
      missingCostPieces: 0,
      channelHistoryStart: null,
    }).map((i) => i.text);
    expect(texts).toContain(`100${N}% du chiffre vient d’un seul produit.`);
    expect(texts).toContain('1,4 pièce par commande, ton record.');
  });

  it('pic et creux : moitié de la médiane, première et dernière demi-heure à part', () => {
    // CA par demi-heure de 20h à 22h30 : 100, 300, 300, 40, 300, 20 € (deux commandes payantes chacune)
    const perSlot = [10_000, 30_000, 30_000, 4_000, 30_000, 2_000];
    const lines = perSlot.flatMap((cents, i) =>
      burst(`2026-11-17 ${20 + Math.floor(i / 2)}:${i % 2 ? '30' : '00'}`, 3, (j) => ({
        linePaidCents: j === 2 ? 0 : cents / 2,
      })),
    );
    const [current] = lives(lines);
    if (!current) throw new Error('un live attendu');
    const texts = liveInsights({
      live: current,
      previous: [],
      missingCostPieces: 0,
      channelHistoryStart: null,
    }).map((i) => i.text);
    // médiane des demi-heures du milieu (300, 300, 40, 300) = 300 € ; creux sous 150 € ; fin à 20 € ignorée
    expect(texts).toContain(
      `Le pic : 300${N}€ entre 20h30 et 21h. Creux entre 21h30 et 22h : 40${N}€ par demi-heure, contre 300${N}€ en temps normal.`,
    );
  });

  it('une demi-heure sans commande au milieu d’une session compte pour 0 €', () => {
    const lines = [
      ...burst('2026-11-17 20:00', 3),
      ...burst('2026-11-17 20:30', 3),
      line({ createdAt: at('2026-11-17 20:55') }),
      line({ createdAt: at('2026-11-17 21:35') }), // 40 min plus tard : même session, 21h sans commande
      ...burst('2026-11-17 21:40', 2),
      ...burst('2026-11-17 22:00', 3),
      ...burst('2026-11-17 22:30', 3),
    ];
    const [current] = lives(lines);
    if (!current) throw new Error('un live attendu');
    const texts = liveInsights({
      live: current,
      previous: [],
      missingCostPieces: 0,
      channelHistoryStart: null,
    }).map((i) => i.text);
    expect(texts.join(' ')).toContain(`Creux entre 21h et 21h30 : 0${N}€ par demi-heure`);
  });

  it('nouvelles acheteuses : seulement avec un mois d’historique sur le canal', () => {
    const [current] = lives(burst('2026-11-17 21:00', 6));
    if (!current) throw new Error('un live attendu');
    const ids = (since: string) =>
      liveInsights({
        live: current,
        previous: [],
        missingCostPieces: 0,
        channelHistoryStart: at(since),
      }).map((i) => i.text);
    expect(ids('2026-10-01 12:00')).toContain(`100${N}% de nouvelles acheteuses.`);
    expect(ids('2026-11-01 12:00').join(' ')).not.toContain('nouvelles acheteuses');
    expect(
      liveInsights({
        live: current,
        previous: [],
        missingCostPieces: 0,
        channelHistoryStart: null,
      }).map((i) => i.id),
    ).not.toContain('new_buyers');
  });

  it('prix d’achat manquants : toujours annoncés, en premier', () => {
    const [current] = lives(burst('2026-11-17 20:00', 5));
    if (!current) throw new Error('un live attendu');
    const insights = liveInsights({
      live: current,
      previous: [],
      missingCostPieces: 12,
      channelHistoryStart: null,
    });
    expect(insights[0]).toEqual({
      id: 'missing_costs',
      text: '12 pièces vendues sans prix d’achat : ta marge est incomplète.',
    });
    expect(insights.length).toBeLessThanOrEqual(INSIGHT_THRESHOLDS.max);
  });

  it('rien d’anormal : pas de constat inventé', () => {
    const before = burst('2026-11-10 20:00', 5, () => ({ buyerKey: 'x', title: 'A' }));
    const now = burst('2026-11-11 20:00', 5, (i) => ({ buyerKey: 'x', title: i % 2 ? 'A' : 'B' }));
    const [previous, current] = lives([...before, ...now]);
    if (!previous || !current) throw new Error('deux lives attendus');
    const ids = liveInsights({
      live: current,
      previous: [previous],
      missingCostPieces: 0,
      channelHistoryStart: null,
    }).map((i) => i.id);
    expect(ids).not.toContain('revenue_per_hour');
    expect(ids).not.toContain('pieces_per_order_record');
    expect(ids).not.toContain('new_buyers');
    expect(ids).not.toContain('missing_costs');
  });

  it('annulations au-dessus de l’habitude, seulement quand elles sont connues', () => {
    const live = (rate: number, known: boolean) => ({
      channel: 'test',
      liveDay: '2026-11-17',
      sessions: [],
      orders: [],
      cancellationsKnown: known,
      kpis: {
        ...(lives(burst('2026-11-17 20:00', 5))[0]?.kpis ?? ({} as never)),
        cancelRate: rate,
      },
    });
    const usual = [live(0.15, true), live(0.15, true)];
    const texts = liveInsights({
      live: live(0.21, true),
      previous: usual,
      missingCostPieces: 0,
      channelHistoryStart: null,
    }).map((i) => i.text);
    expect(texts).toContain(`21${N}% de commandes annulées, contre 15${N}% d’habitude.`);
    const unknown = liveInsights({
      live: live(0.21, false),
      previous: usual,
      missingCostPieces: 0,
      channelHistoryStart: null,
    }).map((i) => i.id);
    expect(unknown).not.toContain('cancel_rate');
  });
});

describe('alertes (docs/07 §2)', () => {
  const withKpis = (
    live: LiveReport,
    over: Partial<LiveReport['kpis']>,
    known = true,
  ): LiveReport => ({
    ...live,
    cancellationsKnown: known,
    kpis: { ...live.kpis, ...over },
  });
  const [base] = lives(burst('2026-11-17 20:00', 5));
  if (!base) throw new Error('un live attendu');

  it('live sous 0,7 × la moyenne du canal sur la période', () => {
    const slow = withKpis(base, { revenuePerHourCents: 5_000 });
    const period = [slow, withKpis(base, { revenuePerHourCents: 20_000 })];
    // moyenne 125 € ; 50 € < 0,7 × 125 €
    expect(liveAlerts(slow, period)).toEqual([{ id: 'below_average', ratio: 0.4 }]);
    expect(liveAlerts(period[1] as LiveReport, period)).toEqual([]);
    expect(liveAlerts(slow, [slow])).toEqual([]); // seul live : pas de moyenne
    expect(ALERT_THRESHOLDS.belowAverageShare).toBe(0.7);
  });

  it('annulations au-dessus de 20 %, seulement quand elles sont connues', () => {
    expect(liveAlerts(withKpis(base, { cancelRate: 0.21 }), [])).toEqual([
      { id: 'high_cancellations', rate: 0.21 },
    ]);
    expect(liveAlerts(withKpis(base, { cancelRate: 0.2 }), [])).toEqual([]);
    expect(liveAlerts(withKpis(base, { cancelRate: 0.5 }, false), [])).toEqual([]);
  });
});

describe('constats d’un canal', () => {
  it('pub saisie et pub prélevée sur les versements : on le dit', () => {
    const finance = (over: Partial<ChannelFinance>) =>
      ({ adsSource: 'entered', adsDeductedFromPayoutsCents: 0, ...over }) as ChannelFinance;
    expect(channelInsights(finance({ adsDeductedFromPayoutsCents: 12_345 }))).toEqual([
      { id: 'ads_deducted', text: `123${N}€ de pub ont été prélevés sur tes versements.` },
    ]);
    expect(channelInsights(finance({}))).toEqual([]);
    expect(
      channelInsights(
        finance({ adsSource: 'from_statements', adsDeductedFromPayoutsCents: 12_345 }),
      ),
    ).toEqual([]);
  });
});

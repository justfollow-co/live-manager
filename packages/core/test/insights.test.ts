import { describe, expect, it } from 'vitest';
import { liveReports } from '../src/engine/lives';
import type { LiveReport } from '../src/engine/lives';
import { buildOrders } from '../src/engine/orders';
import { buildSessions } from '../src/engine/sessions';
import { INSIGHT_THRESHOLDS, liveInsights } from '../src/insights/rules';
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
    const texts = liveInsights({ live: current, previous: [a, b], missingCostPieces: 0 }).map(
      (i) => i.text,
    );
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
    const texts = liveInsights({ live: current, previous: [previous], missingCostPieces: 0 }).map(
      (i) => i.text,
    );
    expect(texts).toContain(`100${N}% du chiffre vient d’un seul produit.`);
    expect(texts).toContain('1,4 pièce par commande, ton record.');
  });

  it('nouvelles acheteuses, pic de la soirée et fin creuse', () => {
    const lines = [
      ...burst('2026-11-17 21:00', 3, () => ({ linePaidCents: 20_000 })),
      ...burst('2026-11-17 21:30', 3, () => ({ linePaidCents: 1_000 })),
      ...burst('2026-11-17 22:00', 2, () => ({ linePaidCents: 1_000 })),
    ];
    const [current] = lives(lines);
    if (!current) throw new Error('un live attendu');
    const texts = liveInsights({ live: current, previous: [], missingCostPieces: 0 }).map(
      (i) => i.text,
    );
    expect(texts).toContain(`100${N}% de nouvelles acheteuses.`);
    expect(texts).toContain(
      `Le pic : 600${N}€ entre 21h et 21h30. Après 21h30, moins de 100${N}€ par demi-heure.`,
    );
  });

  it('prix d’achat manquants : toujours annoncés, en premier', () => {
    const [current] = lives(burst('2026-11-17 20:00', 5));
    if (!current) throw new Error('un live attendu');
    const insights = liveInsights({ live: current, previous: [], missingCostPieces: 12 });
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
    const ids = liveInsights({ live: current, previous: [previous], missingCostPieces: 0 }).map(
      (i) => i.id,
    );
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
    }).map((i) => i.text);
    expect(texts).toContain(`21${N}% de commandes annulées, contre 15${N}% d’habitude.`);
    const unknown = liveInsights({
      live: live(0.21, false),
      previous: usual,
      missingCostPieces: 0,
    }).map((i) => i.id);
    expect(unknown).not.toContain('cancel_rate');
  });
});

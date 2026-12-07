import { describe, expect, it } from 'vitest';
import { channelAdapters } from '../src/channels/registry';
import { liveReports } from '../src/engine/lives';
import { buildSessions } from '../src/engine/sessions';
import { formatInTimeZone } from '../src/values/dates';
import { expected, fixtureData, shopSettings } from './helpers';
import { kpisAsExpected } from './expected-shapes';

interface ExpectedLive extends Record<string, unknown> {
  live_day: string;
  cancellations_known: boolean;
  sessions: Record<string, unknown>[];
}
const want = expected<{
  lives: ExpectedLive[];
  off_live: Record<string, unknown>;
  all: Record<string, unknown>;
}>('lives.json');
const SESSION_FIELDS = [
  'orders_paid',
  'pieces',
  'revenue_products',
  'revenue_per_hour',
  'duration_hours',
  'avg_basket',
];

async function compute() {
  const { merged, orders } = await fixtureData();
  const sessions = buildSessions({
    orders,
    providedSessions: [],
    adapters: channelAdapters,
    timeZone: shopSettings.timeZone,
  });
  return liveReports(orders, sessions, merged.imports, channelAdapters, shopSettings.timeZone);
}

const pick = (o: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, o[k]]));

describe('fixtures/expected/lives.json', () => {
  it('journées de live', async () => {
    const got = await compute();
    expect(got.lives.map((l) => l.liveDay)).toEqual(want.lives.map((l) => l.live_day));
    got.lives.forEach((live, i) => {
      const w = want.lives[i];
      if (!w) throw new Error('journée inattendue');
      const { sessions: wSessions, cancellations_known, ...rest } = w;
      const wKpis = Object.fromEntries(Object.entries(rest).filter(([k]) => k !== 'live_day'));
      expect(kpisAsExpected(live.kpis, Object.keys(wKpis)), live.liveDay).toEqual(wKpis);
      expect(live.cancellationsKnown, live.liveDay).toBe(cancellations_known);
      expect(
        live.sessions.map((s) => ({
          start: formatInTimeZone(s.session.start, shopSettings.timeZone),
          end: formatInTimeZone(s.session.end, shopSettings.timeZone),
          ...kpisAsExpected(s.kpis, SESSION_FIELDS),
        })),
      ).toEqual(wSessions.map((s) => ({ start: s.start, end: s.end, ...pick(s, SESSION_FIELDS) })));
    });
  });

  it('hors live et total', async () => {
    const got = await compute();
    expect(kpisAsExpected(got.offLive, Object.keys(want.off_live))).toEqual(want.off_live);
    expect(kpisAsExpected(got.all, Object.keys(want.all))).toEqual(want.all);
  });
});

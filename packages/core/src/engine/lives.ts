import type { ChannelAdapter } from '../channels/types';
import type { ChannelId, ImportMeta } from '../model/schemas';
import type { LocalDate } from '../values/dates';
import { computeKpis, firstOrderOfBuyer } from './kpis';
import type { Kpis } from './kpis';
import type { Order } from './orders';
import type { Session, SessionResult } from './sessions';
import { orderKey } from './settlements';

export interface SessionReport {
  session: Session;
  kpis: Kpis;
}

/** Rapport d'une journée de live d'un canal (docs/03 §3.5, §4). */
export interface LiveReport {
  channel: ChannelId;
  liveDay: LocalDate;
  sessions: SessionReport[];
  orders: Order[];
  kpis: Kpis;
  /**
   * Annulations connues : chaque session est couverte par un export complet (non partiel) des commandes du
   * canal. Sinon le rapport le dit : un export « À expédier » ne contient pas les annulations.
   */
  cancellationsKnown: boolean;
}

export interface LivesResult {
  lives: LiveReport[];
  offLive: Kpis;
  all: Kpis;
}

function coveredByCompleteExport(
  s: Session,
  imports: readonly ImportMeta[],
  adapters: readonly ChannelAdapter[],
): boolean {
  const adapter = adapters.find((a) => a.id === s.channel);
  if (!adapter?.capabilities.hasCancellations) return false;
  return imports.some((m) => {
    const kind = adapter.fileKinds.find((k) => k.id === m.fileKind);
    return (
      m.channel === s.channel &&
      kind?.role === 'orders' &&
      !m.isPartial &&
      m.coversFrom !== null &&
      m.coversTo !== null &&
      m.coversFrom.getTime() <= s.start.getTime() &&
      s.end.getTime() <= m.coversTo.getTime()
    );
  });
}

/**
 * Acheteuses comptées par la plateforme (docs/03 §12.2) : elles remplacent notre décompte par pseudo, qui
 * n'existe pas sur ce canal. Une journée de plusieurs lives ne les additionne pas (une acheteuse peut revenir) :
 * on ne les reprend que pour une journée d'un seul live.
 */
function withPlatformBuyers(kpis: Kpis, stats: Session['stats']): Kpis {
  if (!stats) return kpis;
  return { ...kpis, buyers: stats.buyers, newBuyers: stats.newBuyers, buyersUnknown: 0 };
}

export function liveReports(
  orders: readonly Order[],
  sessions: SessionResult,
  imports: readonly ImportMeta[],
  adapters: readonly ChannelAdapter[],
  timeZone: string,
): LivesResult {
  const firstOrder = firstOrderOfBuyer(orders);
  const sessionOf = (o: Order) => sessions.sessionOfOrder.get(orderKey(o.channel, o.orderId));
  const days = new Map<string, Session[]>();
  for (const s of sessions.sessions) {
    const key = `${s.channel}\u001f${s.liveDay}`;
    days.set(key, [...(days.get(key) ?? []), s]);
  }
  const lives: LiveReport[] = [];
  for (const list of days.values()) {
    const first = list[0];
    if (!first) continue;
    const ids = new Set(list.map((s) => s.id));
    const dayOrders = orders.filter((o) => {
      const s = sessionOf(o);
      return s !== undefined && ids.has(s.id);
    });
    const duration = (s: Session) => s.end.getTime() - s.start.getTime();
    lives.push({
      channel: first.channel,
      liveDay: first.liveDay,
      orders: dayOrders,
      sessions: list.map((s) => ({
        session: s,
        kpis: withPlatformBuyers(
          computeKpis(
            dayOrders.filter((o) => sessionOf(o)?.id === s.id),
            { timeZone, durationMs: duration(s) },
          ),
          s.stats,
        ),
      })),
      kpis: withPlatformBuyers(
        computeKpis(dayOrders, {
          timeZone,
          durationMs: list.reduce((t, s) => t + duration(s), 0),
          firstOrderOfBuyer: firstOrder,
        }),
        list.length === 1 ? first.stats : null,
      ),
      cancellationsKnown: list.every((s) => coveredByCompleteExport(s, imports, adapters)),
    });
  }
  lives.sort((a, b) => a.liveDay.localeCompare(b.liveDay) || a.channel.localeCompare(b.channel));
  return {
    lives,
    offLive: computeKpis(
      orders.filter((o) => sessionOf(o) === undefined),
      { timeZone },
    ),
    all: computeKpis(orders, { timeZone }),
  };
}

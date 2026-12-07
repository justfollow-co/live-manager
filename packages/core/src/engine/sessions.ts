import type { ChannelAdapter } from '../channels/types';
import type { ChannelId, ProvidedSession } from '../model/schemas';
import { localDateInTimeZone } from '../values/dates';
import type { LocalDate } from '../values/dates';
import type { Order } from './orders';
import { PARAMS } from './params';
import { orderKey } from './settlements';

/** Une session de live : détectée dans les commandes (§3) ou fournie par le canal (§12.1). */
export interface Session {
  id: string;
  channel: ChannelId;
  source: 'detected' | 'provided';
  title: string | null;
  start: Date;
  end: Date;
  /** Journée de live : date locale de `(début − 5 h)`. */
  liveDay: LocalDate;
  /** Chiffres fournis par la plateforme (sessions fournies seulement). */
  stats: ProvidedSession['stats'];
}

export interface SessionInput {
  orders: readonly Order[];
  providedSessions: readonly ProvidedSession[];
  adapters: readonly ChannelAdapter[];
  timeZone: string;
}

function liveDayOf(start: Date, timeZone: string): LocalDate {
  return localDateInTimeZone(new Date(start.getTime() - PARAMS.liveDayCutoffMs), timeZone);
}

/**
 * Sessions détectées d'un canal (docs/03 §3) : commandes d'origine « live », annulées comprises, triées par
 * heure, coupées dès que deux commandes consécutives sont à plus de 45 min ; une grappe de moins de 5
 * commandes n'est pas une session. Sans aucune origine connue (vieil export), toutes les commandes, seuil 8.
 */
export function detectSessions(
  channel: ChannelId,
  orders: readonly Order[],
  timeZone: string,
): Session[] {
  const own = orders.filter((o) => o.channel === channel);
  const sourceKnown = own.some((o) => o.orderSourceRaw !== null);
  const minOrders = sourceKnown ? PARAMS.sessionMinOrders : PARAMS.sessionMinOrdersWithoutSource;
  const candidates = (sourceKnown ? own.filter((o) => o.orderSource === 'live') : [...own]).sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  );
  const clusters: Order[][] = [];
  let current: Order[] = [];
  for (const o of candidates) {
    const last = current[current.length - 1];
    if (last && o.createdAt.getTime() - last.createdAt.getTime() > PARAMS.sessionGapMs) {
      clusters.push(current);
      current = [];
    }
    current.push(o);
  }
  if (current.length) clusters.push(current);
  return clusters
    .filter((c) => c.length >= minOrders)
    .map((c) => {
      const start = c[0]?.createdAt ?? new Date(0);
      const end = c[c.length - 1]?.createdAt ?? start;
      return {
        id: `${channel}:${start.toISOString()}`,
        channel,
        source: 'detected' as const,
        title: null,
        start,
        end,
        liveDay: liveDayOf(start, timeZone),
        stats: null,
      };
    });
}

/** Sessions fournies par le canal : la fin manquante est la dernière commande rattachée. */
function providedSessions(
  channel: ChannelId,
  input: SessionInput,
): { sessions: Session[]; byKey: Map<string, Session> } {
  const byKey = new Map<string, Session>();
  const sessions = input.providedSessions
    .filter((s) => s.channel === channel)
    .map((s) => {
      const times = input.orders
        .filter((o) => o.channel === channel && o.lines[0]?.providedSessionKey === s.sessionKey)
        .map((o) => o.createdAt.getTime());
      const end = s.endsAt ?? new Date(Math.max(s.startsAt.getTime(), ...times));
      const session: Session = {
        id: `${channel}:${s.sessionKey}`,
        channel,
        source: 'provided',
        title: s.title,
        start: s.startsAt,
        end,
        liveDay: liveDayOf(s.startsAt, input.timeZone),
        stats: s.stats,
      };
      byKey.set(s.sessionKey, session);
      return session;
    });
  return { sessions, byKey };
}

export interface SessionResult {
  sessions: Session[];
  /** Clé de commande → session ; une commande absente est « hors live ». */
  sessionOfOrder: Map<string, Session>;
}

/**
 * Sessions de tous les canaux, et rattachement des commandes. Un live appartient à un seul canal (§12.2) :
 * une commande n'est rattachée qu'aux sessions de son canal. Détectées : toute commande du canal, quelle que
 * soit son origine, passée entre le début et la fin (§3.6). Fournies : par l'identifiant du live.
 */
export function buildSessions(input: SessionInput): SessionResult {
  const channels = [...new Set(input.orders.map((o) => o.channel))];
  const sessions: Session[] = [];
  const sessionOfOrder = new Map<string, Session>();
  for (const channel of channels) {
    const adapter = input.adapters.find((a) => a.id === channel);
    const own = input.orders.filter((o) => o.channel === channel);
    if (adapter?.capabilities.sessions === 'provided') {
      const { sessions: list, byKey } = providedSessions(channel, input);
      sessions.push(...list);
      for (const o of own) {
        const key = o.lines[0]?.providedSessionKey;
        const s = key ? byKey.get(key) : undefined;
        if (s) sessionOfOrder.set(orderKey(o.channel, o.orderId), s);
      }
    } else {
      const list = detectSessions(channel, own, input.timeZone);
      sessions.push(...list);
      for (const o of own) {
        const t = o.createdAt.getTime();
        const s = list.find((x) => x.start.getTime() <= t && t <= x.end.getTime());
        if (s) sessionOfOrder.set(orderKey(o.channel, o.orderId), s);
      }
    }
  }
  sessions.sort(
    (a, b) => a.start.getTime() - b.start.getTime() || a.channel.localeCompare(b.channel),
  );
  return { sessions, sessionOfOrder };
}

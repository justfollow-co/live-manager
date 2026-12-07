import { channelAdapters } from '../channels/registry';
import type { ChannelAdapter } from '../channels/types';
import { channelInsights, liveAlerts, liveInsights } from '../insights/rules';
import type { Insight, LiveAlert } from '../insights/rules';
import type { Catalog, ShopSettings } from '../model/settings';
import { CostResolver } from './costs';
import { feeEstimates, financeReport } from './finance';
import type { FinanceInput, FinanceReport } from './finance';
import { liveResults } from './live-result';
import type { LiveResult } from './live-result';
import { liveReports } from './lives';
import type { LivesResult } from './lives';
import type { MergedData } from './merge';
import { buildOrders } from './orders';
import type { Order } from './orders';
import { articleReports, listingReports } from './products';
import type { ProductReport } from './products';
import { buildSessions } from './sessions';
import type { SessionResult } from './sessions';
import { indexOrders, resolveListingKeys } from './settlements';
import { stockReports } from './stock';
import type { StockReport } from './stock';

export interface Analysis {
  orders: Order[];
  sessions: SessionResult;
  lives: LivesResult;
  liveResults: LiveResult[];
  /** Constats de chaque journée de live, dans l'ordre de `lives.lives` (phrases : PDF et partage). */
  insights: Insight[][];
  /** Alertes de chaque journée de live, dans l'ordre de `lives.lives` (pastilles), sur toute la période. */
  alerts: LiveAlert[][];
  /** Constats de chaque canal, dans l'ordre de `finance.channels`. */
  channelInsights: Insight[][];
  listings: ProductReport[];
  articles: ProductReport[];
  finance: FinanceReport;
  stock: StockReport[];
}

/**
 * Tout le moteur sur des données fusionnées : sessions, lives, articles, argent, stock, constats.
 * `now` sert au rythme de vente récent (rupture probable) ; par défaut, la dernière commande connue.
 */
export function analyze(
  merged: MergedData,
  settings: ShopSettings,
  catalog: Catalog,
  options: { adapters?: readonly ChannelAdapter[]; now?: Date } = {},
): Analysis {
  const adapters = options.adapters ?? channelAdapters;
  const orders = buildOrders(merged.orderLines);
  const ordersByKey = indexOrders(orders);
  const costs = new CostResolver(catalog, settings);
  const settlementLines = resolveListingKeys(ordersByKey, merged.settlementLines);
  const input: FinanceInput = {
    orders,
    ordersByKey,
    settlementLines,
    statements: merged.statements,
    payouts: merged.payouts,
    costs,
    settings,
    adapters,
  };
  const sessions = buildSessions({
    orders,
    providedSessions: merged.sessions,
    adapters,
    timeZone: settings.timeZone,
  });
  const lives = liveReports(orders, sessions, merged.imports, adapters, settings.timeZone);
  const results = liveResults({
    lives: lives.lives,
    ordersByKey,
    settlementLines,
    costs,
    settings,
  });
  const historyStart = new Map<string, Date>();
  for (const o of orders) {
    const known = historyStart.get(o.channel);
    if (!known || o.createdAt < known) historyStart.set(o.channel, o.createdAt);
  }
  const insights = lives.lives.map((live, i) =>
    liveInsights({
      live,
      previous: lives.lives.slice(0, i).filter((l) => l.channel === live.channel),
      missingCostPieces: results[i]?.missingCostPieces ?? 0,
      channelHistoryStart: historyStart.get(live.channel) ?? null,
    }),
  );
  const finance = financeReport(input);
  const estimates = feeEstimates(input);
  const last = orders.reduce((t, o) => Math.max(t, o.createdAt.getTime()), 0);
  return {
    orders,
    sessions,
    lives,
    liveResults: results,
    insights,
    alerts: lives.lives.map((live) => liveAlerts(live, lives.lives)),
    channelInsights: finance.channels.map(channelInsights),
    listings: listingReports({ ...input, feeEstimates: estimates }),
    articles: articleReports({ ...input, feeEstimates: estimates }),
    finance,
    stock: stockReports({
      ...input,
      catalog,
      liveDays: lives.lives.map((l) => ({
        day: l.liveDay,
        at: l.sessions[0]?.session.start ?? new Date(0),
      })),
      now: options.now ?? new Date(last),
    }),
  };
}

import { channelAdapters } from '../src/channels/registry';
import { CostResolver } from '../src/engine/costs';
import { feeEstimates, financeReport } from '../src/engine/finance';
import type { FinanceInput } from '../src/engine/finance';
import { listingReports } from '../src/engine/products';
import { indexOrders } from '../src/engine/settlements';
import type { Catalog, ShopSettings } from '../src/model/settings';
import { catalog, fixtureData, shopSettings } from './helpers';

/** Entrées du moteur sur le jeu de test (réglages et catalogue modifiables pour un cas). */
export async function fixtureEngine(over: { settings?: ShopSettings; catalog?: Catalog } = {}) {
  const { merged, orders } = await fixtureData();
  const settings = over.settings ?? shopSettings;
  const costs = new CostResolver(over.catalog ?? catalog, settings);
  const input: FinanceInput = {
    orders,
    ordersByKey: indexOrders(orders),
    settlementLines: merged.settlementLines,
    statements: merged.statements,
    payouts: merged.payouts,
    costs,
    settings,
    adapters: channelAdapters,
  };
  return {
    merged,
    orders,
    input,
    finance: () => financeReport(input),
    products: () => listingReports({ ...input, feeEstimates: feeEstimates(input) }),
  };
}

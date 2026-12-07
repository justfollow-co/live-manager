import { describe, expect, it } from 'vitest';
import { adsCumulativeAt, adsForPeriod, allocateAds, decreasingAdsEntry } from '../src/engine/ads';
import { CostResolver, costFromPurchasePrice } from '../src/engine/costs';
import { feeEstimates, financeReport } from '../src/engine/finance';
import type { FinanceInput } from '../src/engine/finance';
import { computeKpis, firstOrderOfBuyer } from '../src/engine/kpis';
import { liveReports } from '../src/engine/lives';
import { liveResults } from '../src/engine/live-result';
import { buildOrders } from '../src/engine/orders';
import { articleReports } from '../src/engine/products';
import { buildSessions } from '../src/engine/sessions';
import { indexOrders } from '../src/engine/settlements';
import { stockReports } from '../src/engine/stock';
import type { OrderLine, SettlementLine } from '../src/model/schemas';
import type { Catalog, ShopSettings } from '../src/model/settings';
import { at, catalogWith, line, settingsWith, settlement, testAdapter, TZ } from './factory';

function run(
  lines: OrderLine[],
  settlements: SettlementLine[] = [],
  settings = settingsWith(),
  catalog = catalogWith(),
) {
  const orders = buildOrders(lines);
  const ordersByKey = indexOrders(orders);
  const costs = new CostResolver(catalog, settings);
  const input: FinanceInput = {
    orders,
    ordersByKey,
    settlementLines: settlements,
    statements: [],
    payouts: [],
    costs,
    settings,
    adapters: [testAdapter],
  };
  const sessions = buildSessions({
    orders,
    providedSessions: [],
    adapters: [testAdapter],
    timeZone: TZ,
  });
  const lives = liveReports(orders, sessions, [], [testAdapter], TZ);
  return { orders, ordersByKey, costs, input, sessions, lives, settings, catalog };
}

const burst = (start: string, n: number, over: Partial<OrderLine> = {}) =>
  Array.from({ length: n }, (_, i) => {
    const t = at(start);
    return line({ createdAt: new Date(t.getTime() + i * 10 * 60_000), ...over });
  });

describe('sessions (docs/03 §3)', () => {
  it('une session à cheval sur minuit appartient à la journée de son début', () => {
    const { sessions } = run(burst('2026-11-17 23:30', 6));
    expect(sessions.sessions).toHaveLength(1);
    expect(sessions.sessions[0]?.liveDay).toBe('2026-11-17');
  });

  it('une session qui démarre à 0h30 appartient à la veille', () => {
    const { sessions } = run(burst('2026-11-18 00:30', 5));
    expect(sessions.sessions[0]?.liveDay).toBe('2026-11-17');
  });

  it('une grappe de moins de 5 commandes n’est pas une session ; ses commandes sont hors live', () => {
    const { sessions, lives } = run([
      ...burst('2026-11-17 20:00', 4),
      ...burst('2026-11-18 20:00', 5),
    ]);
    expect(sessions.sessions).toHaveLength(1);
    expect(lives.offLive.ordersPaid).toBe(4);
  });

  it('plus de 45 min entre deux commandes : deux sessions, le même jour de live', () => {
    const { sessions, lives } = run([
      ...burst('2026-11-17 12:00', 5),
      ...burst('2026-11-17 20:00', 5),
    ]);
    expect(sessions.sessions).toHaveLength(2);
    expect(lives.lives).toHaveLength(1);
    expect(lives.lives[0]?.sessions).toHaveLength(2);
  });

  it('une commande d’une autre origine pendant la session lui est rattachée', () => {
    const lines = [
      ...burst('2026-11-17 20:00', 5),
      line({
        createdAt: at('2026-11-17 20:15'),
        orderSource: 'listing',
        orderSourceRaw: 'listing',
      }),
    ];
    expect(run(lines).lives.lives[0]?.kpis.ordersPaid).toBe(6);
  });

  it('sans origine des commandes (vieil export) : toutes les commandes, seuil de 8', () => {
    const old = { orderSource: 'unknown' as const, orderSourceRaw: null };
    expect(run(burst('2026-11-17 20:00', 7, old)).sessions.sessions).toHaveLength(0);
    expect(run(burst('2026-11-17 20:00', 8, old)).sessions.sessions).toHaveLength(1);
  });

  it('nouvelles acheteuses : seulement leur toute première commande payée', () => {
    const lines = [
      ...burst('2026-11-17 20:00', 5, { buyerKey: 'fidele' }),
      ...burst('2026-11-18 20:00', 5, { buyerKey: 'fidele' }),
    ];
    const { lives } = run(lines);
    expect(lives.lives.map((l) => l.kpis.newBuyers)).toEqual([1, 0]);
  });

  it('annulations inconnues sans export complet couvrant la session', () => {
    expect(run(burst('2026-11-17 20:00', 5)).lives.lives[0]?.cancellationsKnown).toBe(false);
  });
});

describe('publicité (docs/03 §6.4, §7)', () => {
  const entries = [
    { on: '2026-11-10', cumulativeCents: 10_000 },
    { on: '2026-11-20', cumulativeCents: 30_000 },
  ];

  it('cumul sur une période : différence des cumuls, interpolée et marquée « estimé »', () => {
    expect(adsForPeriod(entries, '2026-11-11', '2026-11-20')).toEqual({
      cents: 20_000,
      estimated: false,
      incomplete: false,
    });
    expect(adsForPeriod(entries, '2026-11-11', '2026-11-15')).toEqual({
      cents: 10_000,
      estimated: true,
      incomplete: false,
    });
    expect(adsCumulativeAt(entries, '2026-11-25')).toEqual({
      cents: 30_000,
      estimated: false,
      incomplete: true,
    });
  });

  it('avant la première saisie : inconnu, jamais 0', () => {
    expect(adsCumulativeAt(entries, '2026-11-01')).toBeNull();
    expect(adsForPeriod(entries, '2026-11-05', '2026-11-15')).toBeNull();
  });

  it('un cumul ne peut pas baisser', () => {
    expect(
      decreasingAdsEntry([...entries, { on: '2026-11-25', cumulativeCents: 20_000 }])?.on,
    ).toBe('2026-11-25');
    expect(decreasingAdsEntry(entries)).toBeNull();
  });

  it('répartition entre les lives au prorata du CA, au centime près', () => {
    const shares = allocateAds(
      [
        { id: 'a', day: '2026-11-12', revenueCents: 100 },
        { id: 'b', day: '2026-11-15', revenueCents: 200 },
        { id: 'c', day: '2026-11-25', revenueCents: 500 },
      ],
      [
        { on: '2026-11-10', cumulativeCents: 0 },
        { on: '2026-11-20', cumulativeCents: 1_000 },
      ],
    );
    expect(shares.get('a')).toBe(333);
    expect(shares.get('b')).toBe(667);
    expect(shares.get('c')).toBeNull(); // après la dernière saisie : part inconnue
  });
});

describe('prix d’achat et TVA (docs/03 §5, §6.5, §12.6)', () => {
  const variant = (prices: { from: string | null; cents: number }[]) => ({
    id: 'v1',
    articleId: 'a1',
    name: 'Pull rayé',
    variation: null,
    sellerSku: 'SKU-1',
    purchasePrices: prices,
    stockStart: null,
    stockEvents: [],
  });
  const linked = (prices: { from: string | null; cents: number }[]): Catalog =>
    catalogWith({
      variants: [variant(prices)],
      links: [{ channel: 'test', listingKey: 'L1', variantId: 'v1', how: 'sku' }],
    });

  it('le coût d’une vente est le prix en vigueur à la date de la commande', () => {
    const catalog = linked([
      { from: null, cents: 1000 },
      { from: '2026-11-15', cents: 1500 },
    ]);
    const lines = [
      line({ createdAt: at('2026-11-10 20:00') }),
      line({ createdAt: at('2026-11-20 20:00') }),
    ];
    const { input } = run(lines, [], settingsWith(), catalog);
    expect(financeReport(input).channels[0]?.cogsCents).toBe((1000 + 1500) * 1.2);
  });

  it('coût arrondi au centime juste après la TVA, puis multiplié', () => {
    const vat = { registered: false, rateBps: 2000, purchasePricesIncludeVat: false };
    expect(costFromPurchasePrice(333, vat)).toBe(400); // 3,996 → 4,00
    expect(costFromPurchasePrice(411, vat)).toBe(493); // 4,932 → 4,93
    expect(costFromPurchasePrice(1, { ...vat, rateBps: 5000 })).toBe(2); // 0,015 → 0,02 (demi supérieur)
  });

  it('boutique assujettie : coût hors taxes, prix saisi TTC ramené en HT', () => {
    const registered = { registered: true, rateBps: 2000, purchasePricesIncludeVat: true };
    expect(costFromPurchasePrice(1200, registered)).toBe(1000);
    expect(costFromPurchasePrice(1000, { ...registered, purchasePricesIncludeVat: false })).toBe(
      1000,
    );
  });

  it('prix d’achat saisis TTC, boutique non assujettie : gardés tels quels', () => {
    expect(
      costFromPurchasePrice(1200, {
        registered: false,
        rateBps: 2000,
        purchasePricesIncludeVat: true,
      }),
    ).toBe(1200);
  });

  it('boutique assujettie : TVA collectée sur les ventes nettes de retours', () => {
    const l = line({ createdAt: at('2026-11-10 20:00'), linePaidCents: 12_000 });
    const settings = settingsWith({
      vat: { registered: true, rateBps: 2000, purchasePricesIncludeVat: false },
    });
    const { input } = run([l], [], settings);
    expect(financeReport(input).channels[0]?.vatCollectedCents).toBe(2_000);
  });

  it('prix d’achat manquant : coût inconnu, compté à part, jamais 0 silencieux', () => {
    const { input } = run([line({ createdAt: at('2026-11-10 20:00'), qty: 3 })]);
    const f = financeReport(input).channels[0];
    expect(f?.missingCostPieces).toBe(3);
    expect(f?.netResultEstimated).toBe(true);
  });

  it('ordre de repli : coût fourni par le canal, puis coût moyen par canal', () => {
    const settings = settingsWith({ averageCostPerChannelCents: { test: 700 } });
    const { costs } = run([], [], settings);
    expect(
      costs.lineCost(line({ createdAt: at('2026-11-10 20:00'), unitCostHintCents: 500 })),
    ).toEqual({ unitCents: 500, source: 'channel_hint' });
    expect(costs.lineCost(line({ createdAt: at('2026-11-10 20:00') }))).toEqual({
      unitCents: 700,
      source: 'channel_average',
    });
  });
});

describe('stock (docs/03 §8)', () => {
  it('stock négatif signalé quand on a vendu plus que le stock connu', () => {
    const catalog = catalogWith({
      variants: [
        {
          id: 'v1',
          articleId: 'a1',
          name: 'Pull',
          variation: null,
          sellerSku: 'SKU-1',
          purchasePrices: [],
          stockStart: { qty: 2, at: at('2026-11-01 00:00') },
          stockEvents: [],
        },
      ],
      links: [{ channel: 'test', listingKey: 'L1', variantId: 'v1', how: 'sku' }],
    });
    const { input } = run(burst('2026-11-17 20:00', 3), [], settingsWith(), catalog);
    const [s] = stockReports({
      ...input,
      catalog,
      liveDays: [{ day: '2026-11-17', at: at('2026-11-17 20:00') }],
      now: at('2026-11-18 12:00'),
    });
    expect(s?.theoretical).toBe(-1);
    expect(s?.negative).toBe(true);
    expect(s?.perLiveDay).toBe(3);
    expect(s?.liveDaysLeft).toBe(0);
  });

  it('inventaire : le dernier compté fait foi ; réassort ajouté ; annulée libère sa pièce', () => {
    const catalog = catalogWith({
      variants: [
        {
          id: 'v1',
          articleId: 'a1',
          name: 'Pull',
          variation: null,
          sellerSku: 'SKU-1',
          purchasePrices: [],
          stockStart: { qty: 10, at: at('2026-11-01 00:00') },
          stockEvents: [
            { at: at('2026-11-10 00:00'), kind: 'inventory', qty: 20 },
            { at: at('2026-11-12 00:00'), kind: 'restock', qty: 5 },
          ],
        },
      ],
      links: [{ channel: 'test', listingKey: 'L1', variantId: 'v1', how: 'sku' }],
    });
    const lines = [
      line({ createdAt: at('2026-11-05 20:00') }), // avant l'inventaire : déjà compté
      line({ createdAt: at('2026-11-15 20:00'), qty: 2 }),
      line({ createdAt: at('2026-11-15 20:10'), isCancelled: true }),
    ];
    const { input } = run(lines, [], settingsWith(), catalog);
    const [s] = stockReports({ ...input, catalog, liveDays: [], now: at('2026-11-16 12:00') });
    expect(s?.theoretical).toBe(20 + 5 - 2);
  });

  it('une pièce intégralement remboursée revient en stock, sauf si le réglage est coupé', () => {
    const catalog = catalogWith({
      variants: [
        {
          id: 'v1',
          articleId: 'a1',
          name: 'Pull',
          variation: null,
          sellerSku: 'SKU-1',
          purchasePrices: [{ from: null, cents: 1000 }],
          stockStart: { qty: 5, at: at('2026-11-01 00:00') },
          stockEvents: [],
        },
      ],
      links: [{ channel: 'test', listingKey: 'L1', variantId: 'v1', how: 'sku' }],
    });
    const sold = line({ createdAt: at('2026-11-15 20:00') });
    const partial = line({ createdAt: at('2026-11-15 20:05') });
    const settlements = [
      settlement(sold, { total: 1800 }),
      settlement(sold, {
        total: -2000,
        customerRefund: -2000,
        grossSales: 0,
        grossSalesRefund: -2000,
      }),
      settlement(partial, { total: 1000, customerRefund: -500, grossSalesRefund: -500 }), // geste commercial
    ];
    for (const back of [true, false]) {
      const settings = settingsWith({ returnsBackToStock: back });
      const { input } = run([sold, partial], settlements, settings, catalog);
      const [s] = stockReports({ ...input, catalog, liveDays: [], now: at('2026-11-30 12:00') });
      expect(s?.returnedSince).toBe(back ? 1 : 0);
      expect(financeReport(input).channels[0]?.returnedGoodsCents).toBe(back ? 1200 : 0);
    }
  });
});

describe('résultat non calculable (docs/03 §6.4) et frais saisis (§12.8)', () => {
  const lines = () => burst('2026-11-17 20:00', 5);

  it('commandes non réglées, aucune source de frais : résultat « — » avec la raison', () => {
    const { input } = run(lines());
    const report = financeReport(input);
    expect(report.channels[0]?.netResultCents).toBeNull();
    expect(report.channels[0]?.netResultUnavailableReason).toBe('no_fee_source');
    expect(report.channels[0]?.customersPaidTotalCents).toBeGreaterThan(0); // reste affiché
    expect(report.all.netResultCents).toBeNull();
    expect(report.all.unavailableChannels).toEqual(['test']);
  });

  it('taux saisi par le vendeur : estimation arrondie une fois sur le total', () => {
    const settings = settingsWith({
      manualFees: { test: { rateBps: 1234 } },
    });
    const { input } = run(lines(), [], settings);
    const f = financeReport(input).channels[0];
    // 5 × (2499 payé) − 12,34 % de 5 × 2000 ; pas de frais fixes par commande
    expect(f?.pendingEstimateCents).toBe(5 * 2499 - 1234);
    expect(f?.pendingFeeSource).toBe('manual_rate');
    expect(f?.netResultCents).not.toBeNull();
  });

  it('résultat d’un live : même règle, publicité répartie', () => {
    const settings = settingsWith({
      ads: { test: [{ on: '2026-11-18', cumulativeCents: 3_000 }] },
      manualFees: { test: { rateBps: 1000 } },
    });
    const r = run(lines(), [], settings);
    const [result] = liveResults({
      lives: r.lives.lives,
      ordersByKey: r.ordersByKey,
      settlementLines: [],
      costs: r.costs,
      settings,
    });
    expect(result?.adsShareCents).toBe(3_000);
    expect(result?.resultCents).toBe(5 * 2499 - 1000 - 3_000);
    expect(result?.estimated).toBe(true);
    const none = run(lines());
    const [missing] = liveResults({
      lives: none.lives.lives,
      ordersByKey: none.ordersByKey,
      settlementLines: [],
      costs: none.costs,
      settings: none.settings,
    });
    expect(missing?.resultCents).toBeNull();
    expect(missing?.unavailableReason).toBe('no_fee_source');
  });
});

describe('acheteuses (docs/03 §4)', () => {
  it('sans pseudo : ni nouvelle ni fidèle, comptée à part', () => {
    const orders = buildOrders([
      line({ createdAt: at('2026-11-17 20:00'), buyerKey: 'x' }),
      line({ createdAt: at('2026-11-17 20:10'), buyerKey: 'x' }),
      line({ createdAt: at('2026-11-17 20:20'), buyerKey: null }),
      line({ createdAt: at('2026-11-17 20:30'), buyerKey: null }),
    ]);
    const k = computeKpis(orders, { timeZone: TZ, firstOrderOfBuyer: firstOrderOfBuyer(orders) });
    expect(k.buyers).toBe(1);
    expect(k.newBuyers).toBe(1);
    expect(k.buyersUnknown).toBe(2);
  });
});

describe('publicité prélevée sur les versements (docs/03 §6.4)', () => {
  const ls = burst('2026-11-17 20:00', 5);
  // chaque commande : 1 900 € de règlement hors pub, 100 € de pub GMV prélevés
  const withDeduction = ls.map((l) => settlement(l, { total: 1_800, ads: -100 }));
  const channel = (settings: ShopSettings, settlements = withDeduction) =>
    financeReport(run(ls, settlements, settings).input).channels[0];
  const live = (settings: ShopSettings, settlements = withDeduction) => {
    const r = run(ls, settlements, settings);
    return liveResults({
      lives: r.lives.lives,
      ordersByKey: r.ordersByKey,
      settlementLines: settlements,
      costs: r.costs,
      settings,
    })[0];
  };
  const entry = (on: string, cumulativeCents: number) =>
    settingsWith({ ads: { test: [{ on, cumulativeCents }] } });

  it('sans saisie : la pub vient des relevés, sans changer le résultat', () => {
    const f = channel(settingsWith());
    expect(f?.adsSource).toBe('from_statements');
    expect(f?.adsCents).toBe(500);
    expect(f?.adsDeductedFromPayoutsCents).toBe(500);
    expect(f?.families.ads).toBe(-500);
    // le taux de reversement ne compte pas la pub
    expect(f?.settleRatio).toBeCloseTo(1_900 / 2_499, 10);
  });

  it('la saisie l’emporte ; le prélèvement est rajouté au règlement, compté une fois', () => {
    const fromStatements = channel(settingsWith());
    const noAds = channel(entry('2026-11-30', 0)); // « Je ne fais pas de pub »
    const entered = channel(entry('2026-11-30', 2_000));
    expect(noAds?.adsSource).toBe('entered');
    expect(noAds?.adsCents).toBe(0);
    expect((noAds?.netResultCents ?? 0) - (fromStatements?.netResultCents ?? 0)).toBe(500);
    expect((noAds?.netResultCents ?? 0) - (entered?.netResultCents ?? 0)).toBe(2_000);
  });

  it('ni saisie ni prélèvement : résultat calculé sans la pub, signalé', () => {
    const f = channel(
      settingsWith(),
      ls.map((l) => settlement(l, { total: 1_900 })),
    );
    expect(f?.adsSource).toBe('not_entered');
    expect(f?.adsCents).toBe(0);
    expect(f?.netResultCents).not.toBeNull();
    const r = live(
      settingsWith(),
      ls.map((l) => settlement(l, { total: 1_900 })),
    );
    expect(r?.adsStatus).toBe('not_entered');
    expect(r?.resultCents).not.toBeNull();
  });

  it('live : saisie, relevés, ou après la dernière saisie', () => {
    const fromStatements = live(settingsWith());
    expect(fromStatements?.adsStatus).toBe('from_statements');
    expect(fromStatements?.settledCents).toBe(5 * 1_900);
    expect(fromStatements?.adsShareCents).toBe(500);
    const entered = live(entry('2026-11-30', 2_000));
    expect(entered?.adsStatus).toBe('entered');
    expect(entered?.adsShareCents).toBe(2_000);
    expect(entered?.adsDeductedCents).toBe(500);
    const after = live(entry('2026-11-10', 2_000));
    expect(after?.adsStatus).toBe('after_last_entry');
    expect(after?.estimated).toBe(true);
  });
});

describe('marge d’un article (docs/03 §12.4)', () => {
  const catalog = catalogWith({
    variants: [
      {
        id: 'v1',
        articleId: 'a1',
        name: 'Pull',
        variation: null,
        sellerSku: 'SKU-1',
        purchasePrices: [{ from: null, cents: 1000 }],
        stockStart: null,
        stockEvents: [],
      },
    ],
    links: [{ channel: 'test', listingKey: 'L1', variantId: 'v1', how: 'sku' }],
  });

  it('sans pièce réglée : recette estimée au taux du canal, étiquetée « estimé »', () => {
    const settings: ShopSettings = settingsWith({
      manualFees: { test: { rateBps: 2000 } },
    });
    const { input } = run([line({ createdAt: at('2026-11-17 20:00') })], [], settings, catalog);
    const [p] = articleReports({ ...input, feeEstimates: feeEstimates(input) });
    expect(p?.netPerPieceEstimated).toBe(true);
    expect(p?.netPerPieceCents).toBe(1600);
    expect(p?.marginPerPieceCents).toBe(1600 - 1200);
  });

  it('sans règlement ni taux : pas de marge, seulement la marge brute « avant frais »', () => {
    const { input } = run(
      [line({ createdAt: at('2026-11-17 20:00') })],
      [],
      settingsWith(),
      catalog,
    );
    const [p] = articleReports({ ...input, feeEstimates: feeEstimates(input) });
    expect(p?.marginPerPieceCents).toBeNull();
    expect(p?.grossMarginCents).toBe(2000 - 1200);
  });

  it('la marge peut dépasser la marge brute (port encaissé > étiquette)', () => {
    const l = line({ createdAt: at('2026-11-17 20:00') });
    const { input } = run(
      [l],
      [settlement(l, { total: 2300, shippingNet: 400, fees: -100 })],
      settingsWith(),
      catalog,
    );
    const [p] = articleReports({ ...input, feeEstimates: feeEstimates(input) });
    expect(p?.marginPerPieceCents).toBe(2300 - 1200);
    expect(p?.marginPerPieceCents ?? 0).toBeGreaterThan(p?.grossMarginCents ?? 0);
  });
});

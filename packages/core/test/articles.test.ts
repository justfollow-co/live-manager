import { describe, expect, it } from 'vitest';
import {
  acceptProposal,
  linkListings,
  mergeVariants,
  normalizeName,
  normalizeSku,
  openProposals,
  refuseProposal,
  trigramSimilarity,
} from '../src/engine/articles';
import { CostResolver } from '../src/engine/costs';
import { feeEstimates } from '../src/engine/finance';
import { buildOrders } from '../src/engine/orders';
import { articleReports } from '../src/engine/products';
import { indexOrders } from '../src/engine/settlements';
import { stockReports } from '../src/engine/stock';
import { channelAdapters } from '../src/channels/registry';
import type { Catalog } from '../src/model/settings';
import { at, catalogWith, line, listingOf, settingsWith, settlement, testAdapter } from './factory';

const pull = catalogWith({
  variants: [
    {
      id: 'v_pull',
      articleId: 'a_pull',
      name: 'Pull rayé',
      variation: 'Bleu, M',
      sellerSku: 'PULL-RAYE-M',
      purchasePrices: [{ from: null, cents: 1000 }],
      stockStart: { qty: 10, at: at('2026-11-01 00:00') },
      stockEvents: [],
    },
  ],
  links: [{ channel: 'other', listingKey: 'X1', variantId: 'v_pull', how: 'sku' }],
});

describe('normalisation et similarité', () => {
  it('référence comparée sans casse ni espaces', () => {
    expect(normalizeSku(' Pull-Rayé m ')).toBe('pull-rayém');
  });

  it('nom sans accents ni ponctuation', () => {
    expect(normalizeName('Pull RAYÉ — Bleu, M')).toBe('pull raye bleu m');
  });

  it('trigrammes : identiques = 1, sans rapport ≈ 0', () => {
    expect(trigramSimilarity('Pull rayé', 'pull raye')).toBe(1);
    expect(trigramSimilarity('Pull rayé', 'Jupe plissée')).toBeLessThan(0.2);
    expect(trigramSimilarity('', 'x')).toBe(0);
  });
});

describe('articles et fiches (docs/03 §12.3)', () => {
  it('même référence sur deux canaux → un seul article, sans rien demander', () => {
    const l = line({
      createdAt: at('2026-11-17 20:00'),
      sellerSku: 'pull-raye-m ',
      title: 'Super pull',
    });
    const result = linkListings([listingOf(l)], pull);
    expect(result.linkedBySku).toEqual([
      { channel: 'test', listingKey: 'L1', variantId: 'v_pull' },
    ]);
    expect(result.created).toEqual([]);
    expect(result.proposals).toEqual([]);
  });

  it('nom proche sans référence commune → proposition, jamais de rattachement', () => {
    const l = line({
      createdAt: at('2026-11-17 20:00'),
      sellerSku: null,
      title: 'Pull rayé',
      variation: 'Bleu, M',
    });
    const result = linkListings([listingOf(l)], pull);
    expect(result.linkedBySku).toEqual([]);
    // une fiche = un article : la vente compte tout de suite, sans toucher au stock du pull
    expect(result.created).toEqual(['v:test:L1']);
    const link = result.catalog.links.find((x) => x.channel === 'test');
    expect(link?.variantId).toBe('v:test:L1');
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]?.candidates.map((c) => c.variantId)).toEqual(['v_pull']);
    expect(result.proposals[0]?.candidates[0]?.score).toBe(1);
  });

  it('accepter la proposition rattache la fiche à l’article proposé', () => {
    const l = line({ createdAt: at('2026-11-17 20:00'), sellerSku: null });
    const { catalog, proposals } = linkListings([listingOf(l)], pull);
    const [proposal] = proposals;
    if (!proposal) throw new Error('proposition attendue');
    const merged = acceptProposal(catalog, proposal, 'v_pull');
    expect(merged.links.find((x) => x.channel === 'test')).toEqual({
      channel: 'test',
      listingKey: 'L1',
      variantId: 'v_pull',
      how: 'manual',
    });
    expect(merged.variants.map((v) => v.id)).toEqual(['v_pull']);
  });

  it('un refus est mémorisé : la proposition ne revient pas', () => {
    const l = line({ createdAt: at('2026-11-17 20:00'), sellerSku: null });
    const { catalog, proposals } = linkListings([listingOf(l)], pull);
    const [proposal] = proposals;
    if (!proposal) throw new Error('proposition attendue');
    expect(openProposals([listingOf(l)], catalog)).toHaveLength(1);
    const refused = refuseProposal(catalog, proposal, 'v_pull');
    expect(openProposals([listingOf(l)], refused)).toEqual([]);
    expect(linkListings([listingOf(l)], { ...pull, refusals: refused.refusals }).proposals).toEqual(
      [],
    );
  });

  it('noms différents : ni rattachement ni proposition', () => {
    const l = line({
      createdAt: at('2026-11-17 20:00'),
      sellerSku: null,
      title: 'Jupe plissée',
      variation: null,
    });
    const result = linkListings([listingOf(l)], pull);
    expect(result.proposals).toEqual([]);
    expect(result.created).toHaveLength(1);
  });

  it('fiches d’un canal au même titre : un article à plusieurs variantes', () => {
    const a = line({
      createdAt: at('2026-11-17 20:00'),
      sellerSku: null,
      listingKey: 'A',
      title: 'Robe',
      variation: 'Rouge',
    });
    const b = line({
      createdAt: at('2026-11-17 20:00'),
      sellerSku: null,
      listingKey: 'B',
      title: 'Robe',
      variation: 'Noir',
    });
    const { catalog, proposals } = linkListings([listingOf(a), listingOf(b)], catalogWith());
    const ids = new Set(catalog.variants.map((v) => v.articleId));
    expect(ids.size).toBe(1);
    expect(proposals).toEqual([]);
  });

  it('fusionner deux variantes reprend le prix et le stock manquants', () => {
    const catalog: Catalog = catalogWith({
      variants: [
        {
          id: 'k',
          articleId: 'a',
          name: 'x',
          variation: null,
          sellerSku: null,
          purchasePrices: [],
          stockStart: null,
          stockEvents: [],
        },
        {
          id: 'd',
          articleId: 'b',
          name: 'x',
          variation: null,
          sellerSku: null,
          purchasePrices: [{ from: null, cents: 5 }],
          stockStart: { qty: 3, at: at('2026-11-01 00:00') },
          stockEvents: [],
        },
      ],
      links: [{ channel: 'test', listingKey: 'L', variantId: 'd', how: 'created' }],
    });
    const merged = mergeVariants(catalog, 'k', 'd');
    expect(merged.variants).toHaveLength(1);
    expect(merged.variants[0]?.purchasePrices).toEqual([{ from: null, cents: 5 }]);
    expect(merged.variants[0]?.stockStart?.qty).toBe(3);
    expect(merged.links[0]?.variantId).toBe('k');
    expect(mergeVariants(catalog, 'k', 'k')).toBe(catalog);
  });
});

describe('deux canaux, un article (docs/03 §12.4, §12.5)', () => {
  const other = { ...testAdapter, id: 'other', label: 'Autre canal de test' };
  const settings = settingsWith();

  function twoChannels() {
    const onTest = line({ createdAt: at('2026-11-17 20:00'), sellerSku: 'PULL-RAYE-M', qty: 2 });
    const onOther = line({
      createdAt: at('2026-11-17 21:00'),
      channel: 'other',
      listingKey: 'X1',
      sellerSku: 'PULL-RAYE-M',
      qty: 1,
    });
    const { catalog } = linkListings([listingOf(onTest)], pull);
    const orders = buildOrders([onTest, onOther]);
    const ordersByKey = indexOrders(orders);
    const settlementLines = [
      settlement(onTest, { total: 3_400 }), // 17 € par pièce
      settlement(onOther, { total: 1_500 }), // 15 € par pièce
    ];
    const costs = new CostResolver(catalog, settings);
    const input = {
      orders,
      ordersByKey,
      settlementLines,
      statements: [],
      payouts: [],
      costs,
      settings,
      adapters: [...channelAdapters, testAdapter, other],
    };
    return { catalog, input };
  }

  it('stock commun : toute vente, sur n’importe quel canal, le fait baisser', () => {
    const { catalog, input } = twoChannels();
    const [s] = stockReports({ ...input, catalog, liveDays: [], now: at('2026-11-18 12:00') });
    expect(s?.soldSince).toBe(3);
    expect(s?.theoretical).toBe(7);
  });

  it('marge par canal pour le même article', () => {
    const { input } = twoChannels();
    const reports = articleReports({ ...input, feeEstimates: feeEstimates(input) });
    expect(reports.map((r) => [r.channel, r.variantId, r.marginPerPieceCents])).toEqual([
      ['test', 'v_pull', 1700 - 1200],
      ['other', 'v_pull', 1500 - 1200],
    ]);
  });
});

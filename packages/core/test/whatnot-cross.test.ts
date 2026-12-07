import { describe, expect, it } from 'vitest';
import { whatnotAdapter } from '../src/channels/whatnot';
import { analyze } from '../src/engine/analyze';
import { linkListings } from '../src/engine/articles';
import { importApiResponses } from '../src/engine/import';
import { mergeImports } from '../src/engine/merge';
import type { ApiResponse } from '../src/channels/types';
import { at } from './factory';
import { catalog, ctx, importAllFixtures, shopSettings } from './helpers';
import { recordedResponses } from './whatnot-replay';

/**
 * Jeu croisé TikTok Shop + Whatnot (docs/05, étape 3). Le compte Whatnot enregistré n'a aucune référence, et
 * ses lots partagent un produit modèle (docs/02c §6) : le jeu est dérivé des réponses enregistrées en donnant à
 * trois lots vendus en live un produit à eux et la référence d'un article du jeu TikTok, comme chez un vendeur
 * qui a un catalogue. Seuls ces deux champs changent ; prix, frais et dates restent ceux de Whatnot.
 */
const SKU = 'ENSEMBLE_CAPE_TAUPE';
const variant = catalog.variants.find((v) => v.sellerSku === SKU);
if (!variant) throw new Error(`référence absente du catalogue : ${SKU}`);

interface ItemPage {
  data: {
    order_id: string;
    product_id: string | null;
    purchased_item: { sku: string | null } | null;
  }[];
}

/** Trois commandes payées, non offertes, du live du 04/12, réglées dans le rapport. */
const CHOSEN = new Set(['order_0002', 'order_0003', 'order_0004']);

function crossResponses(): ApiResponse[] {
  return recordedResponses().map((r) => {
    if (r.request.kind !== 'api' || !r.request.path.endsWith('/items')) return r;
    const body = structuredClone(r.body) as ItemPage;
    for (const item of body.data) {
      if (CHOSEN.has(item.order_id) && item.purchased_item) {
        item.product_id = 'product_cross';
        item.purchased_item.sku = SKU;
      }
    }
    return { ...r, body };
  });
}

async function crossData() {
  const whatnot = await importApiResponses(whatnotAdapter, crossResponses(), ctx);
  const merged = mergeImports([...(await importAllFixtures()), whatnot]);
  const withStock = {
    ...catalog,
    variants: catalog.variants.map((v) =>
      v.id === variant?.id ? { ...v, stockStart: { qty: 50, at: at('2026-11-01 00:00') } } : v,
    ),
  };
  const linked = linkListings(merged.listings, withStock);
  return { merged, linked, analysis: analyze(merged, shopSettings, linked.catalog) };
}

describe('jeu croisé : mêmes références sur TikTok Shop et Whatnot', () => {
  it('les trois commandes choisies sont des ventes payées et réglées', async () => {
    const { merged } = await crossData();
    const lines = merged.orderLines.filter((l) => CHOSEN.has(l.orderId));
    expect(lines.map((l) => [l.sellerSku, l.isCancelled, l.isGift])).toEqual([
      [SKU, false, false],
      [SKU, false, false],
      [SKU, false, false],
    ]);
    const settled = new Set(merged.settlementLines.flatMap((l) => l.orderId ?? []));
    expect([...CHOSEN].every((id) => settled.has(id))).toBe(true);
  });

  it('la fiche Whatnot est rattachée par sa référence, sans rien demander', async () => {
    const { linked } = await crossData();
    expect(linked.linkedBySku.filter((l) => l.variantId === variant?.id)).toEqual([
      { channel: 'whatnot', listingKey: 'product:product_cross', variantId: variant?.id },
    ]);
    expect(linked.proposals.filter((p) => p.listingKey === 'product:product_cross')).toEqual([]);
  });

  it('un article, deux fiches : une ligne par canal, marge propre à chaque canal', async () => {
    const { analysis } = await crossData();
    const rows = analysis.articles.filter((r) => r.variantId === variant?.id);
    expect(rows.map((r) => r.channel).sort()).toEqual(['tiktok_shop', 'whatnot']);
    const wn = rows.find((r) => r.channel === 'whatnot');
    expect(wn?.pieces).toBe(3);
    expect(wn?.piecesSettled).toBe(3);
    // Marge Whatnot = recette nette réelle (rapport financier) − prix d'achat.
    expect(wn?.marginPerPieceCents).toBe((wn?.netPerPieceCents ?? 0) - (wn?.unitCostCents ?? 0));
    const tt = rows.find((r) => r.channel === 'tiktok_shop');
    expect(tt?.netPerPieceCents).not.toBe(wn?.netPerPieceCents);
  });

  it('stock commun : les ventes des deux canaux le font baisser', async () => {
    const { analysis } = await crossData();
    const stock = analysis.stock.find((s) => s.variantId === variant?.id);
    const tiktokPieces = analysis.articles
      .filter((r) => r.variantId === variant?.id && r.channel === 'tiktok_shop' && !r.isGift)
      .reduce((s, r) => s + r.pieces, 0);
    expect(stock?.soldSince).toBe(tiktokPieces + 3);
    expect(stock?.theoretical).toBe(50 - tiktokPieces - 3 + (stock?.returnedSince ?? 0));
  });

  it('le total « tous canaux » est la somme des canaux', async () => {
    const { analysis } = await crossData();
    const { channels, all } = analysis.finance;
    expect(channels.map((c) => c.channel)).toEqual(['tiktok_shop', 'whatnot']);
    expect(channels.every((c) => c.netResultCents !== null)).toBe(true);
    expect(all.netResultCents).toBe(channels.reduce((s, c) => s + (c.netResultCents ?? 0), 0));
    expect(all.customersPaidTotalCents).toBe(
      channels.reduce((s, c) => s + c.customersPaidTotalCents, 0),
    );
    expect(all.unavailableChannels).toEqual([]);
  });
});

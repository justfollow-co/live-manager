import { describe, expect, it } from 'vitest';
import { whatnotAdapter } from '../src/channels/whatnot';
import { analyze } from '../src/engine/analyze';
import type { ChannelFinance } from '../src/engine/finance';
import { importApiResponses } from '../src/engine/import';
import { mergeImports } from '../src/engine/merge';
import type { ChannelImport } from '../src/model/schemas';
import type { ShopSettings } from '../src/model/settings';
import { applyBps } from '../src/values/rounding';
import { catalogWith, settingsWith } from './factory';
import { ctx } from './helpers';
import { recordedResponses } from './whatnot-replay';

/**
 * Frais d'une commande Whatnot, dans l'ordre de docs/03 §12.8 : constatés (rapport financier), sinon taux
 * constaté sur le compte, sinon taux saisi, sinon « avant frais » — et le remplacement commande par commande.
 */
const base = await importApiResponses(whatnotAdapter, recordedResponses(), ctx);

function finance(imp: ChannelImport, over: Partial<ShopSettings> = {}): ChannelFinance {
  const settings = settingsWith({ timeZone: ctx.timeZone, ...over });
  const f = analyze(mergeImports([imp]), settings, catalogWith()).finance.channels[0];
  if (!f) throw new Error('canal absent');
  return f;
}

/** L'import sans les lignes de règlement des commandes choisies. */
function without(imp: ChannelImport, drop: (orderId: string) => boolean): ChannelImport {
  return {
    ...imp,
    settlementLines: imp.settlementLines.filter((l) => l.orderId === null || !drop(l.orderId)),
  };
}

const paidOrders = [
  ...new Set(base.orderLines.filter((l) => !l.isCancelled).map((l) => l.orderId)),
];
const settledOrders = new Set(base.settlementLines.flatMap((l) => l.orderId ?? []));
/** Dix commandes payées, réglées, non offertes : elles deviendront « pas encore dans le rapport ». */
const ten = new Set(
  paidOrders
    .filter((id) => settledOrders.has(id))
    .filter((id) => base.orderLines.some((l) => l.orderId === id && !l.isGift))
    .slice(0, 10),
);
const tenTotal = base.orderLines
  .filter((l) => ten.has(l.orderId))
  .reduce((s, l) => s + l.orderAmountCents, 0);
const tenProducts = base.orderLines
  .filter((l) => ten.has(l.orderId))
  .reduce((s, l) => s + l.linePaidCents, 0);

describe('Whatnot : frais dans l’ordre de docs/03 §12.8', () => {
  it('1. constatés : chaque commande réglée porte ses frais réels du rapport', () => {
    const f = finance(base);
    expect(f.ordersSettled).toBe(175);
    expect(f.families.commission).toBeLessThan(0);
    expect(f.families.payment_fees).toBeLessThan(0);
    // Les deux commandes « en attente » sont des cadeaux sans montant : rien à estimer.
    expect(f.pendingBaseCents).toBe(0);
  });

  it('2. commande pas encore dans le rapport : taux constaté du compte, « estimé »', () => {
    const full = finance(base);
    const f = finance(without(base, (id) => ten.has(id)));
    expect(f.ordersPending).toBe(full.ordersPending + 10);
    expect(f.pendingFeeSource).toBe('observed');
    expect(f.netResultEstimated).toBe(true);
    const ratio = f.settleRatio ?? 0;
    expect(ratio).toBeGreaterThan(0.9);
    expect(f.pendingBaseCents).toBe(tenTotal);
    // Estimation = base × taux constaté, arrondie une fois (calcul exact dans le moteur).
    expect(Math.abs((f.pendingEstimateCents ?? 0) - tenTotal * ratio)).toBeLessThanOrEqual(1);
  });

  it('3. compte sans aucune transaction réglée : taux saisi par le vendeur, « taux saisi »', () => {
    const none = without(base, () => true);
    const f = finance(none, { manualFees: { whatnot: { rateBps: 1000 } } });
    expect(f.settleRatio).toBeNull();
    expect(f.pendingFeeSource).toBe('manual_rate');
    const paidTotal = f.customersPaidTotalCents;
    const products = base.orderLines
      .filter((l) => !l.isCancelled)
      .reduce((s, l) => s + l.linePaidCents, 0);
    expect(f.pendingEstimateCents).toBe(paidTotal - applyBps(products, 1000));
  });

  it('4. rien : « avant frais », pas de résultat inventé', () => {
    const f = finance(without(base, () => true));
    expect(f.pendingFeeSource).toBeNull();
    expect(f.pendingEstimateCents).toBeNull();
    expect(f.netResultCents).toBeNull();
    expect(f.netResultUnavailableReason).toBe('no_fee_source');
  });

  it('remplacement commande par commande : une commande réglée quitte l’estimation', () => {
    const partial = finance(
      without(base, (id) => ten.has(id)),
      {
        manualFees: { whatnot: { rateBps: 1000 } },
      },
    );
    // Le taux constaté l'emporte sur le taux saisi dès qu'il existe.
    expect(partial.pendingFeeSource).toBe('observed');
    const full = finance(base, { manualFees: { whatnot: { rateBps: 1000 } } });
    // Les dix commandes réglées sortent de l'attente : leur règlement réel remplace l'estimation.
    expect(full.ordersPending).toBe(partial.ordersPending - 10);
    expect(full.pendingBaseCents).toBe(partial.pendingBaseCents - tenTotal);
    expect(full.settledTotalCents).toBeGreaterThan(partial.settledTotalCents);
    expect(tenProducts).toBeGreaterThan(0);
  });
});

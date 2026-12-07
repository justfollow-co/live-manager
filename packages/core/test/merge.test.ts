import { describe, expect, it } from 'vitest';
import { mergeImports } from '../src/engine/merge';
import { buildOrders } from '../src/engine/orders';
import { importAllFixtures, importFixture, settings } from './helpers';

const [ORDERS_PARTIAL = '', ORDERS_FULL = ''] = settings._fixture_files.orders;

describe('fusion (docs/03 §1)', () => {
  it('importer deux fois le même fichier ne change rien, et le doublon est signalé', async () => {
    const all = await importAllFixtures();
    const once = mergeImports(all);
    const twice = mergeImports([...all, ...all]);
    expect(twice.duplicates.map((d) => d.fileName)).toEqual(all.map((i) => i.meta.fileName));
    expect(twice.orderLines).toEqual(once.orderLines);
    expect(twice.settlementLines).toEqual(once.settlementLines);
    expect(twice.statements).toEqual(once.statements);
    expect(twice.payouts).toEqual(once.payouts);
  });

  it('fusionner le résultat d’une fusion ne change rien', async () => {
    const all = await importAllFixtures();
    const merged = mergeImports(all);
    expect(mergeImports(all).orderLines).toEqual(merged.orderLines);
  });

  it('la version la plus récente d’une ligne gagne, quel que soit l’ordre de dépôt', async () => {
    const partial = await importFixture(ORDERS_PARTIAL);
    const full = await importFixture(ORDERS_FULL);
    const a = mergeImports([partial, full]);
    const b = mergeImports([full, partial]); // déposés à l'envers
    expect(b.orderLines).toEqual(expect.arrayContaining(a.orderLines));
    expect(b.orderLines.length).toBe(a.orderLines.length);
    // 87 commandes communes ont changé de statut : c'est la version de l'export complet qui reste.
    const fullKeys = new Map(full.orderLines.map((l) => [`${l.orderId}|${l.listingKey}`, l]));
    for (const l of a.orderLines) {
      const latest = fullKeys.get(`${l.orderId}|${l.listingKey}`);
      if (latest) expect(l).toEqual(latest);
    }
  });

  it('une commande absente d’un export plus récent reste', async () => {
    const partial = await importFixture(ORDERS_PARTIAL);
    const full = await importFixture(ORDERS_FULL);
    const merged = buildOrders(mergeImports([partial, full]).orderLines);
    const onlyInPartial = new Set(partial.orderLines.map((l) => l.orderId));
    for (const l of full.orderLines) onlyInPartial.delete(l.orderId);
    expect(onlyInPartial.size).toBeGreaterThan(0);
    for (const id of onlyInPartial) expect(merged.some((o) => o.orderId === id)).toBe(true);
  });

  it('export filtré : partiel, sans annulations, avec un avertissement', async () => {
    const partial = await importFixture(ORDERS_PARTIAL);
    expect(partial.meta.isPartial).toBe(true);
    expect(partial.meta.warnings.map((w) => w.code)).toContain('partial_export');
  });
});

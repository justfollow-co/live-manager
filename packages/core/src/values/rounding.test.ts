import { describe, expect, it } from 'vitest';
import {
  allocateCents,
  applyBps,
  divRound,
  mulDivRound,
  perUnit,
  ratio,
  roundCents,
} from './rounding';

describe('arrondis au centime (docs/03, « Arrondis »)', () => {
  it('demi supérieur, en s’éloignant de zéro', () => {
    expect(divRound(5, 2)).toBe(3);
    expect(divRound(-5, 2)).toBe(-3);
    expect(divRound(5, -2)).toBe(-3);
    expect(divRound(4, 3)).toBe(1);
    expect(mulDivRound(80_934, 925_000, 1_075_000)).toBe(69_641); // 69 640,79
  });

  it('exact au-delà des entiers sûrs d’un flottant', () => {
    expect(mulDivRound(9_000_000_000, 9_000_000_000, 9_000_000_000)).toBe(9_000_000_000);
  });

  it('division par zéro refusée', () => {
    expect(() => divRound(1, 0)).toThrow(RangeError);
  });

  it('taux en points de base ; moyennes ; rapports', () => {
    expect(applyBps(1_000, 1_234)).toBe(123);
    expect(perUnit(10, 4)).toBe(2.5);
    expect(perUnit(10, 0)).toBeNull();
    expect(roundCents(2.5)).toBe(3);
    expect(roundCents(-2.5)).toBe(-3);
    expect(ratio(1, 4)).toBe(0.25);
    expect(ratio(1, 0)).toBeNull();
  });
});

describe('répartition au prorata (allocateCents)', () => {
  it('ne perd ni ne crée aucun centime', () => {
    expect(allocateCents(1000, [1, 1, 1])).toEqual([334, 333, 333]);
    expect(allocateCents(-1000, [1, 1, 1])).toEqual([-334, -333, -333]);
    expect(allocateCents(999, [2000, 1000])).toEqual([666, 333]);
  });
  it('donne les centimes restants aux plus grands restes', () => {
    expect(allocateCents(10, [1, 2, 3])).toEqual([2, 3, 5]);
  });
  it('partage également quand tous les poids sont nuls', () => {
    expect(allocateCents(5, [0, 0])).toEqual([3, 2]);
    expect(allocateCents(0, [0, 7])).toEqual([0, 0]);
  });
  it('rend une liste vide sans poids', () => {
    expect(allocateCents(5, [])).toEqual([]);
  });
});

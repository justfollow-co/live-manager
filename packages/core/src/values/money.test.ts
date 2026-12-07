import { describe, expect, it } from 'vitest';
import { parseMoney } from './money';

describe('parseMoney', () => {
  it.each([
    ['5,99 EUR', 599, 'EUR'],
    ['0 EUR', 0, 'EUR'],
    ['138,79 EUR', 13879, 'EUR'],
    ['23,89 €', 2389, 'EUR'],
    ['-4.99', -499, null],
    ['42.00', 4200, null],
    ['1 234,56 EUR', 123456, 'EUR'],
    ['1 234,5 EUR', 123450, 'EUR'],
    ['12,3\t', 1230, null],
    ['-0.00', 0, null],
  ])('%s → %i centimes', (raw, cents, currency) => {
    expect(parseMoney(raw)).toEqual({ cents, currency });
  });

  it('vide ou « / » → null', () => {
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('\t')).toBeNull();
    expect(parseMoney('/')).toBeNull();
    expect(parseMoney(undefined)).toBeNull();
  });

  it('illisible → undefined, jamais un nombre inventé', () => {
    expect(parseMoney('abc')).toBeUndefined();
    expect(parseMoney('1,234,56')).toBeUndefined();
    expect(parseMoney('1.999')).toBeUndefined();
  });

  it('ne passe jamais par un flottant (0,1 + 0,2)', () => {
    const a = parseMoney('0,10')?.cents ?? NaN;
    const b = parseMoney('0,20')?.cents ?? NaN;
    expect(a + b).toBe(30);
  });
});

import { describe, expect, it } from 'vitest';
import {
  formatInTimeZone,
  parseSlashDate,
  parseUsDateTime,
  startOfLocalDate,
  zonedTimeToInstant,
} from './dates';

const PARIS = 'Europe/Paris';

describe('parseUsDateTime (exports de commandes)', () => {
  it('lit MM/DD/YYYY h:mm:ss AM/PM à l’heure de la boutique', () => {
    const d = parseUsDateTime('11/24/2026 7:59:48 PM\t', PARIS);
    expect(d?.toISOString()).toBe('2026-11-24T18:59:48.000Z'); // UTC+1 en novembre
    expect(d && formatInTimeZone(d, PARIS)).toBe('2026-11-24 19:59:48');
  });

  it('12 AM = minuit, 12 PM = midi', () => {
    expect(formatInTimeZone(parseUsDateTime('11/24/2026 12:05:00 AM', PARIS) as Date, PARIS)).toBe(
      '2026-11-24 00:05:00',
    );
    expect(formatInTimeZone(parseUsDateTime('11/24/2026 12:05:00 PM', PARIS) as Date, PARIS)).toBe(
      '2026-11-24 12:05:00',
    );
  });

  it('heure d’été : UTC+2', () => {
    expect(parseUsDateTime('07/14/2026 9:00:00 PM', PARIS)?.toISOString()).toBe(
      '2026-07-14T19:00:00.000Z',
    );
  });

  it('vide → null ; illisible ou date impossible → undefined', () => {
    expect(parseUsDateTime('\t', PARIS)).toBeNull();
    expect(parseUsDateTime('2026-11-24 19:59', PARIS)).toBeUndefined();
    expect(parseUsDateTime('02/30/2026 1:00:00 PM', PARIS)).toBeUndefined();
    expect(parseUsDateTime('24/11/2026 7:59:48 PM', PARIS)).toBeUndefined();
  });
});

describe('changements d’heure', () => {
  it('heure inexistante (29/03/2026 2h30) : décalée vers l’avant', () => {
    const d = zonedTimeToInstant(
      { year: 2026, month: 3, day: 29, hour: 2, minute: 30, second: 0 },
      PARIS,
    );
    expect(formatInTimeZone(d, PARIS)).toBe('2026-03-29 03:30:00');
  });

  it('heure ambiguë (25/10/2026 2h30) : la première occurrence', () => {
    const d = zonedTimeToInstant(
      { year: 2026, month: 10, day: 25, hour: 2, minute: 30, second: 0 },
      PARIS,
    );
    expect(d.toISOString()).toBe('2026-10-25T00:30:00.000Z'); // encore UTC+2
  });
});

describe('parseSlashDate (relevés)', () => {
  it('YYYY/MM/DD → YYYY-MM-DD', () => {
    expect(parseSlashDate('2026/11/30')).toBe('2026-11-30');
    expect(parseSlashDate('/')).toBeNull();
    expect(parseSlashDate('30/11/2026')).toBeUndefined();
  });

  it('début de journée dans le fuseau', () => {
    expect(startOfLocalDate('2026-11-30', PARIS).toISOString()).toBe('2026-11-29T23:00:00.000Z');
  });
});

import { zonedTimeToInstant } from '../../values/dates';

/**
 * `Toutes commande-2026-11-23-10_38.csv` (docs/02 §1) : date de génération, heure de la boutique.
 * `null` si le nom ne la porte pas (fichier renommé).
 */
export function generatedAtFromOrdersFileName(name: string, timeZone: string): Date | null {
  const m = /(\d{4})-(\d{2})-(\d{2})-(\d{2})_(\d{2})(?:\D|$)/.exec(name);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  return zonedTimeToInstant(
    { year: y ?? 0, month: mo ?? 0, day: d ?? 0, hour: h ?? 0, minute: mi ?? 0, second: 0 },
    timeZone,
  );
}

/**
 * `income_20261130120037(UTC+1).xlsx` (docs/02 §2) : date de génération avec son décalage UTC explicite.
 * `null` si le nom ne la porte pas.
 */
export function generatedAtFromFinanceFileName(name: string): Date | null {
  const m = /(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\(UTC([+-])(\d{1,2})(?::?(\d{2}))?\)/.exec(
    name,
  );
  if (!m) return null;
  const [, y, mo, d, h, mi, s, sign, oh, om] = m;
  const offsetMin = (Number(oh) * 60 + Number(om ?? 0)) * (sign === '-' ? -1 : 1);
  const utc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  return new Date(utc - offsetMin * 60_000);
}

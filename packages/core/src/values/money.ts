import { cleanCell } from './text';

export interface ParsedMoney {
  /** Montant en centimes entiers ; jamais de flottant (CLAUDE.md, règle 3). */
  cents: number;
  /** Code devise lu dans la valeur (`EUR`, `€` → `EUR`), sinon `null`. */
  currency: string | null;
}

const CURRENCY_SYMBOLS: Readonly<Record<string, string>> = { '€': 'EUR', $: 'USD', '£': 'GBP' };

/**
 * Lit un montant écrit en texte et le convertit en centimes entiers, sans passer par un flottant.
 * Formats acceptés : `5,99 EUR`, `0 EUR`, `138,79 EUR`, `23,89 €`, `-4.99`, `1 234,56 EUR`, `42.00`.
 * Renvoie `null` si la valeur est vide ou marquée absente (`/`), et `undefined` si elle est illisible
 * (l'appelant décide : avertissement, jamais de plantage).
 */
export function parseMoney(value: unknown): ParsedMoney | null | undefined {
  let s = cleanCell(value);
  if (s === '' || s === '/') return null;

  let currency: string | null = null;
  const code = /\s*([A-Z]{3})$/.exec(s);
  if (code?.[1]) {
    currency = code[1];
    s = s.slice(0, code.index);
  } else {
    const last = s.slice(-1);
    const symbol = CURRENCY_SYMBOLS[last];
    if (symbol) {
      currency = symbol;
      s = s.slice(0, -1);
    }
  }
  s = s.replace(/\s/g, '');

  const match = /^([+-]?)(\d+)(?:[.,](\d{1,2}))?$/.exec(s);
  if (!match) return undefined;
  const [, sign = '', units = '0', decimals = ''] = match;
  const cents = Number(units) * 100 + Number(decimals.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) return undefined;
  return { cents: sign === '-' && cents !== 0 ? -cents : cents, currency };
}

/** Montant en centimes, `0` si absent, `undefined` si illisible. */
export function parseCentsOrZero(value: unknown): number | undefined {
  const parsed = parseMoney(value);
  if (parsed === undefined) return undefined;
  return parsed === null ? 0 : parsed.cents;
}

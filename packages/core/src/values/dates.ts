import { cleanCell } from './text';

/** Date du calendrier, sans heure ni fuseau : `YYYY-MM-DD`. */
export type LocalDate = string;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function wallClockIn(instant: Date, timeZone: string): WallClock {
  const parts: Record<string, number> = {};
  for (const p of formatterFor(timeZone).formatToParts(instant)) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  return {
    year: parts.year ?? 0,
    month: parts.month ?? 0,
    day: parts.day ?? 0,
    hour: parts.hour ?? 0,
    minute: parts.minute ?? 0,
    second: parts.second ?? 0,
  };
}

function wallClockAsUtcMs(w: WallClock): number {
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
}

/** Vérifie qu'un fuseau IANA est connu (`Europe/Paris`). */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

/**
 * Instant correspondant à une heure murale dans le fuseau de la boutique.
 * Heure qui n'existe pas (passage à l'heure d'été) : décalée d'une heure vers l'avant.
 * Heure ambiguë (passage à l'heure d'hiver) : la première des deux.
 */
export function zonedTimeToInstant(w: WallClock, timeZone: string): Date {
  const target = wallClockAsUtcMs(w);
  const offsetAt = (ms: number) => wallClockAsUtcMs(wallClockIn(new Date(ms), timeZone)) - ms;
  const HALF_DAY = 12 * 3600 * 1000;
  const before = offsetAt(target - HALF_DAY);
  const after = offsetAt(target + HALF_DAY);
  const valid = [target - before, target - after].filter(
    (t) => wallClockAsUtcMs(wallClockIn(new Date(t), timeZone)) === target,
  );
  // Heure ambiguë : la première occurrence ; heure inexistante : décalage d'avant le changement (vers l'avant).
  return new Date(valid.length > 0 ? Math.min(...valid) : target - before);
}

/** Heure murale d'un instant dans un fuseau : `YYYY-MM-DD HH:mm:ss`. */
export function formatInTimeZone(instant: Date, timeZone: string): string {
  const w = wallClockIn(instant, timeZone);
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${w.year}-${p2(w.month)}-${p2(w.day)} ${p2(w.hour)}:${p2(w.minute)}:${p2(w.second)}`;
}

/** Date du calendrier d'un instant dans un fuseau. */
export function localDateInTimeZone(instant: Date, timeZone: string): LocalDate {
  return formatInTimeZone(instant, timeZone).slice(0, 10);
}

function isRealDate(year: number, month: number, day: number): boolean {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/**
 * `MM/DD/YYYY h:mm:ss AM|PM` (format américain des exports de commandes, docs/02 §1.3), heure de la boutique.
 * Renvoie `null` si vide, `undefined` si illisible.
 */
export function parseUsDateTime(value: unknown, timeZone: string): Date | null | undefined {
  const s = cleanCell(value);
  if (s === '') return null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2}):(\d{2}) ([AP]M)$/i.exec(s);
  if (!m) return undefined;
  const [, mo, d, y, h, mi, se, ampm] = m;
  const month = Number(mo);
  const day = Number(d);
  const year = Number(y);
  let hour = Number(h);
  if (hour < 1 || hour > 12 || !isRealDate(year, month, day)) return undefined;
  if (ampm?.toUpperCase() === 'AM') hour = hour === 12 ? 0 : hour;
  else hour = hour === 12 ? 12 : hour + 12;
  const minute = Number(mi);
  const second = Number(se);
  if (minute > 59 || second > 59) return undefined;
  return zonedTimeToInstant({ year, month, day, hour, minute, second }, timeZone);
}

/** `YYYY/MM/DD` (relevés, docs/02 §2.1) → `YYYY-MM-DD`. `null` si vide ou `/`, `undefined` si illisible. */
export function parseSlashDate(value: unknown): LocalDate | null | undefined {
  const s = cleanCell(value);
  if (s === '' || s === '/') return null;
  const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(s);
  if (!m) return undefined;
  const [, y, mo, d] = m;
  if (!isRealDate(Number(y), Number(mo), Number(d))) return undefined;
  return `${y}-${mo?.padStart(2, '0')}-${d?.padStart(2, '0')}`;
}

/** Début de la journée `date` dans le fuseau de la boutique. */
export function startOfLocalDate(date: LocalDate, timeZone: string): Date {
  const [y, mo, d] = date.split('-').map(Number);
  return zonedTimeToInstant(
    { year: y ?? 0, month: mo ?? 1, day: d ?? 1, hour: 0, minute: 0, second: 0 },
    timeZone,
  );
}

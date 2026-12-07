import type { AdsEntry } from '../model/settings';
import type { LocalDate } from '../values/dates';
import { mulDivRound } from '../values/rounding';

/**
 * Publicité (docs/03 §7, §6.4). Le vendeur saisit le total dépensé depuis le début, à une date ; rien d'autre.
 */

export interface CumulativeAt {
  cents: number;
  /** Interpolé entre deux saisies : « estimé ». */
  estimated: boolean;
  /** Après la dernière saisie : la dépense depuis n'est pas connue. */
  incomplete: boolean;
}

const DAY_MS = 86_400_000;
const dayIndex = (d: LocalDate) => Date.parse(`${d}T00:00:00Z`) / DAY_MS;

function sorted(entries: readonly AdsEntry[]): AdsEntry[] {
  return [...entries].sort((a, b) => a.on.localeCompare(b.on));
}

/** Un cumul ne peut pas baisser (§7) : renvoie la première saisie fautive, ou `null`. */
export function decreasingAdsEntry(entries: readonly AdsEntry[]): AdsEntry | null {
  let previous: AdsEntry | undefined;
  for (const e of sorted(entries)) {
    if (previous && e.cumulativeCents < previous.cumulativeCents) return e;
    previous = e;
  }
  return null;
}

/**
 * Cumul dépensé à la fin d'une journée : saisi, sinon interpolé linéairement entre les deux saisies qui
 * l'encadrent (arrondi une fois au centime), sinon la dernière saisie (incomplet). Avant la première saisie :
 * inconnu (`null`).
 */
export function adsCumulativeAt(entries: readonly AdsEntry[], day: LocalDate): CumulativeAt | null {
  const list = sorted(entries);
  const first = list[0];
  if (!first || day < first.on) return null;
  let before = first;
  for (const e of list) {
    if (e.on === day) return { cents: e.cumulativeCents, estimated: false, incomplete: false };
    if (e.on < day) before = e;
    else {
      const span = dayIndex(e.on) - dayIndex(before.on);
      const done = dayIndex(day) - dayIndex(before.on);
      const cents =
        before.cumulativeCents +
        mulDivRound(e.cumulativeCents - before.cumulativeCents, done, span);
      return { cents, estimated: true, incomplete: false };
    }
  }
  return { cents: before.cumulativeCents, estimated: false, incomplete: true };
}

export interface AdsForPeriod {
  cents: number;
  estimated: boolean;
  incomplete: boolean;
}

/**
 * Dépense d'une période `[du, au]` (dates locales incluses) = cumul à la fin − cumul la veille du début (§6.4).
 * `null` si la période commence avant la première saisie : la dépense d'avant n'est pas connue.
 */
export function adsForPeriod(
  entries: readonly AdsEntry[],
  from: LocalDate,
  to: LocalDate,
): AdsForPeriod | null {
  const end = adsCumulativeAt(entries, to);
  const dayBefore = new Date((dayIndex(from) - 1) * DAY_MS).toISOString().slice(0, 10);
  const start = adsCumulativeAt(entries, dayBefore);
  if (!end || !start) return null;
  return {
    cents: end.cents - start.cents,
    estimated: end.estimated || start.estimated,
    incomplete: end.incomplete || start.incomplete,
  };
}

export interface AdsShareInput {
  id: string;
  day: LocalDate;
  revenueCents: number;
}

/**
 * Répartition de la publicité entre les lives (§6.4) : la dépense d'un intervalle de saisie (après la saisie
 * précédente, jusqu'à celle-ci incluse) est partagée entre ses lives au prorata de leur CA — une clé de
 * répartition, pas une attribution. Plus forts restes : la somme des parts égale la dépense. Un live après la
 * dernière saisie n'a pas de part connue (`null`).
 */
export function allocateAds(
  lives: readonly AdsShareInput[],
  entries: readonly AdsEntry[],
): Map<string, number | null> {
  const list = sorted(entries);
  const out = new Map<string, number | null>(lives.map((l) => [l.id, null]));
  let previous: AdsEntry | null = null;
  for (const e of list) {
    const inInterval = lives.filter(
      (l) => (previous === null || l.day > previous.on) && l.day <= e.on,
    );
    const spend = e.cumulativeCents - (previous?.cumulativeCents ?? 0);
    previous = e;
    if (!inInterval.length) continue;
    const totalRevenue = inInterval.reduce((s, l) => s + l.revenueCents, 0);
    const weight = (l: AdsShareInput) => (totalRevenue === 0 ? 1 : l.revenueCents);
    const totalWeight = totalRevenue === 0 ? inInterval.length : totalRevenue;
    const shares = inInterval.map((l) => {
      const exact = (spend * weight(l)) / totalWeight;
      return { id: l.id, floor: Math.floor(exact), rest: exact - Math.floor(exact) };
    });
    let left = spend - shares.reduce((s, x) => s + x.floor, 0);
    for (const s of [...shares].sort((a, b) => b.rest - a.rest || a.id.localeCompare(b.id))) {
      if (left <= 0) break;
      s.floor += 1;
      left -= 1;
    }
    for (const s of shares) out.set(s.id, s.floor);
  }
  return out;
}

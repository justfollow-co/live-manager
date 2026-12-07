import type { LiveReport } from '../engine/lives';

/**
 * Constats automatiques d'un rapport de live (docs/03 §10) : des règles, pas d'IA. Seuils et formulations
 * vivent ici, et nulle part ailleurs. Tutoiement, phrases courtes, chiffres d'abord.
 */

export const INSIGHT_THRESHOLDS = {
  /** Nombre de lives précédents servant de moyenne. */
  historyLives: 10,
  /** Écart de CA par heure à la moyenne, pour être signalé. */
  revenuePerHourDelta: 0.15,
  /** Part du chiffre d'un seul produit, pour être signalée. */
  topProductShare: 0.4,
  /** Écart du taux d'annulation à l'habitude, en points. */
  cancelRateDelta: 0.05,
  /** Part de nouvelles acheteuses, pour être signalée. */
  newBuyersShare: 0.6,
  /** En dessous, une demi-heure est « creuse » (centimes). */
  quietHalfHourCents: 10_000,
  /** Nombre minimum de demi-heures creuses en fin de live pour le dire. */
  quietTailSlots: 2,
  /** Au plus six constats par live. */
  max: 6,
} as const;

export type InsightId =
  | 'missing_costs'
  | 'revenue_per_hour'
  | 'top_product'
  | 'pieces_per_order_record'
  | 'cancel_rate'
  | 'new_buyers'
  | 'peak';

export interface Insight {
  id: InsightId;
  text: string;
}

export interface InsightInput {
  live: LiveReport;
  /** Lives précédents du même canal, du plus ancien au plus récent. */
  previous: readonly LiveReport[];
  /** Pièces vendues sans prix d'achat pendant ce live. */
  missingCostPieces: number;
}

const NNBSP = ' ';
const number = (x: number, digits = 0) =>
  new Intl.NumberFormat('fr-FR', {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  }).format(x);
const euros = (cents: number) => `${number(Math.round(cents / 100))}${NNBSP}€`;
const percent = (x: number) => `${number(Math.round(x * 100))}${NNBSP}%`;
const signedPercent = (x: number) => `${x >= 0 ? '+' : '−'}${percent(Math.abs(x))}`;
const hour = (slot: string) => {
  const [h = '00', m = '00'] = slot.slice(11, 16).split(':');
  return m === '00' ? `${Number(h)}h` : `${Number(h)}h${m}`;
};
const nextSlot = (slot: string) => {
  const [h = 0, m = 0] = slot.slice(11, 16).split(':').map(Number);
  const minutes = (h * 60 + m + 30) % (24 * 60);
  return `${slot.slice(0, 11)}${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
};
const average = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

type Rule = (input: InsightInput) => string | null;

/**
 * Règles, dans l'ordre où leurs constats s'affichent. Le prix d'achat manquant passe en premier : un chiffre
 * incomplet est toujours annoncé (CLAUDE.md, règle 7), même quand six autres constats sont vrais.
 */
export const INSIGHT_RULES: readonly [InsightId, Rule][] = [
  [
    'missing_costs',
    ({ missingCostPieces }) =>
      missingCostPieces > 0
        ? `${number(missingCostPieces)} ${missingCostPieces > 1 ? 'pièces vendues' : 'pièce vendue'} sans prix d’achat : ta marge est incomplète.`
        : null,
  ],
  [
    'revenue_per_hour',
    ({ live, previous }) => {
      const now = live.kpis.revenuePerHourCents;
      const history = previous
        .slice(-INSIGHT_THRESHOLDS.historyLives)
        .map((l) => l.kpis.revenuePerHourCents)
        .filter((x): x is number => x !== null);
      if (now === null || history.length === 0) return null;
      const mean = average(history);
      if (mean <= 0) return null;
      const delta = now / mean - 1;
      if (Math.abs(delta) < INSIGHT_THRESHOLDS.revenuePerHourDelta) return null;
      const over =
        history.length === 1
          ? 'ton live précédent'
          : `ta moyenne des ${history.length} derniers lives`;
      return `${euros(now)}/h : ${signedPercent(delta)} par rapport à ${over}.`;
    },
  ],
  [
    'top_product',
    ({ live }) => {
      const share = live.kpis.topProduct?.share ?? null;
      if (share === null || share < INSIGHT_THRESHOLDS.topProductShare) return null;
      return `${percent(share)} du chiffre vient d’un seul produit.`;
    },
  ],
  [
    'pieces_per_order_record',
    ({ live, previous }) => {
      const now = live.kpis.piecesPerOrder;
      const before = previous
        .map((l) => l.kpis.piecesPerOrder)
        .filter((x): x is number => x !== null);
      if (now === null || before.length === 0 || now <= Math.max(...before)) return null;
      return `${number(now, 1)} pièce par commande, ton record.`;
    },
  ],
  [
    'cancel_rate',
    ({ live, previous }) => {
      const now = live.kpis.cancelRate;
      const usual = previous
        .filter((l) => l.cancellationsKnown)
        .slice(-INSIGHT_THRESHOLDS.historyLives)
        .map((l) => l.kpis.cancelRate)
        .filter((x): x is number => x !== null);
      if (!live.cancellationsKnown || now === null || usual.length === 0) return null;
      const mean = average(usual);
      if (Math.abs(now - mean) < INSIGHT_THRESHOLDS.cancelRateDelta) return null;
      return `${percent(now)} de commandes annulées, contre ${percent(mean)} d’habitude.`;
    },
  ],
  [
    'new_buyers',
    ({ live }) => {
      const { newBuyers, buyers } = live.kpis;
      if (newBuyers === null || buyers === 0) return null;
      const share = newBuyers / buyers;
      if (share < INSIGHT_THRESHOLDS.newBuyersShare) return null;
      return `${percent(share)} de nouvelles acheteuses.`;
    },
  ],
  [
    'peak',
    ({ live }) => {
      const slots = live.kpis.byHalfHour;
      if (slots.length < 2) return null;
      let peak = slots[0];
      for (const s of slots) if (peak && s.revenueCents > peak.revenueCents) peak = s;
      if (!peak) return null;
      let text = `Le pic : ${euros(peak.revenueCents)} entre ${hour(peak.slot)} et ${hour(nextSlot(peak.slot))}.`;
      let tail = 0;
      for (let i = slots.length - 1; i >= 0; i--) {
        const s = slots[i];
        if (!s || s === peak || s.revenueCents >= INSIGHT_THRESHOLDS.quietHalfHourCents) break;
        tail += 1;
      }
      const firstQuiet = slots[slots.length - tail];
      if (tail >= INSIGHT_THRESHOLDS.quietTailSlots && firstQuiet) {
        text += ` Après ${hour(firstQuiet.slot)}, moins de ${euros(INSIGHT_THRESHOLDS.quietHalfHourCents)} par demi-heure.`;
      }
      return text;
    },
  ],
];

export function liveInsights(input: InsightInput): Insight[] {
  const out: Insight[] = [];
  for (const [id, rule] of INSIGHT_RULES) {
    const text = rule(input);
    if (text !== null) out.push({ id, text });
  }
  return out.slice(0, INSIGHT_THRESHOLDS.max);
}

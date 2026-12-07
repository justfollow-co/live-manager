import type { ChannelFinance } from '../engine/finance';
import type { LiveReport } from '../engine/lives';

/**
 * Deux niveaux, des règles et pas d'IA ; seuils et formulations vivent ici, et nulle part ailleurs :
 * - les **constats** (docs/03 §10) : des phrases, pour l'export PDF et le lien de partage. Tutoiement, phrases
 *   courtes, chiffres d'abord ;
 * - les **alertes** (docs/07 §2) : des pastilles chaudes sur les écrans de chiffres, sans phrase.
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
  /** Historique minimum du canal avant le live (jours) pour parler de nouvelles acheteuses. */
  newBuyersMinHistoryDays: 30,
  /**
   * Une demi-heure est « creuse » sous cette part de la médiane des demi-heures du live. La première et la
   * dernière demi-heure (mise en route, fin) ne comptent ni dans la médiane ni comme creuses.
   */
  quietShareOfMedian: 0.5,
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
  | 'peak'
  | 'ads_deducted';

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
  /** Première commande connue du canal (historique) ; `null` : inconnue. */
  channelHistoryStart: Date | null;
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
/** Demi-heure suivante d'une tranche `YYYY-MM-DD HH:mm` (heure locale, lue comme une heure sans fuseau). */
const nextSlot = (slot: string) =>
  new Date(Date.parse(`${slot.replace(' ', 'T')}:00Z`) + 30 * 60_000)
    .toISOString()
    .slice(0, 16)
    .replace('T', ' ');
const average = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const median = (xs: readonly number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] ?? 0) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
};
const DAY_MS = 86_400_000;

type Slot = LiveReport['kpis']['byHalfHour'][number];

/**
 * Demi-heures du live, une demi-heure sans commande comprise (CA 0) : seule une tranche isolée peut manquer
 * dans une session, deux tranches vides de suite font plus que l'écart qui coupe une session (45 min).
 */
function continuousSlots(slots: readonly Slot[]): Slot[] {
  const out: Slot[] = [];
  for (const s of slots) {
    const previous = out[out.length - 1];
    if (previous) {
      const gap = nextSlot(previous.slot);
      if (gap !== s.slot && nextSlot(gap) === s.slot)
        out.push({ slot: gap, orders: 0, revenueCents: 0 });
    }
    out.push(s);
  }
  return out;
}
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
    ({ live, channelHistoryStart }) => {
      const { newBuyers, buyers } = live.kpis;
      const start = live.sessions[0]?.session.start ?? live.orders[0]?.createdAt;
      // Sans un mois d'historique, toute acheteuse est « nouvelle » : rien à dire.
      if (
        !channelHistoryStart ||
        !start ||
        start.getTime() - channelHistoryStart.getTime() <
          INSIGHT_THRESHOLDS.newBuyersMinHistoryDays * DAY_MS
      )
        return null;
      if (newBuyers === null || buyers === 0) return null;
      const share = newBuyers / buyers;
      if (share < INSIGHT_THRESHOLDS.newBuyersShare) return null;
      return `${percent(share)} de nouvelles acheteuses.`;
    },
  ],
  [
    'peak',
    ({ live }) => {
      const slots = continuousSlots(live.kpis.byHalfHour);
      if (slots.length < 2) return null;
      let peak = slots[0];
      for (const s of slots) if (peak && s.revenueCents > peak.revenueCents) peak = s;
      if (!peak) return null;
      let text = `Le pic : ${euros(peak.revenueCents)} entre ${hour(peak.slot)} et ${hour(nextSlot(peak.slot))}.`;
      // Creux : demi-heures sous la moitié de la médiane, hors première et dernière de chaque session (mise en
      // route, fin) ; le plus long creux, sans jamais enjamber deux sessions.
      const inner = live.sessions.map((s) => continuousSlots(s.kpis.byHalfHour).slice(1, -1));
      const all = inner.flat();
      if (all.length >= 2) {
        const usual = median(all.map((s) => s.revenueCents));
        let best: Slot[] = [];
        for (const session of inner) {
          let run: Slot[] = [];
          for (const s of session) {
            run = s.revenueCents < INSIGHT_THRESHOLDS.quietShareOfMedian * usual ? [...run, s] : [];
            if (run.length > best.length) best = run;
          }
        }
        const first = best[0];
        const last = best[best.length - 1];
        if (first && last) {
          const mean = average(best.map((s) => s.revenueCents));
          text += ` Creux entre ${hour(first.slot)} et ${hour(nextSlot(last.slot))} : ${euros(mean)} par demi-heure, contre ${euros(usual)} en temps normal.`;
        }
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

/** Constats d'un canal sur la période (docs/03 §10). */
export function channelInsights(finance: ChannelFinance): Insight[] {
  const out: Insight[] = [];
  // Saisie et prélèvement : la saisie compte, le prélèvement est rajouté au règlement (§6.4). On le dit.
  if (finance.adsSource === 'entered' && finance.adsDeductedFromPayoutsCents > 0) {
    out.push({
      id: 'ads_deducted',
      text: `${euros(finance.adsDeductedFromPayoutsCents)} de pub ont été prélevés sur tes versements.`,
    });
  }
  return out;
}

export const ALERT_THRESHOLDS = {
  /** Live sous la moyenne : CA par heure sous cette part de la moyenne du canal sur la période. */
  belowAverageShare: 0.7,
  /** Annulations élevées : au-dessus de cette part des commandes du live (seulement si elles sont connues). */
  cancelRate: 0.2,
} as const;

export type LiveAlert =
  | {
      id: 'below_average';
      /** CA par heure / moyenne du canal, pour la pastille « 0,55 × moyenne ». */ ratio: number;
    }
  | { id: 'high_cancellations'; rate: number };

/**
 * Alertes d'un live (docs/07 §2) : ce qui allume une pastille chaude. `periodLives` : les lives du même canal
 * sur la période affichée, celui-ci compris.
 */
export function liveAlerts(live: LiveReport, periodLives: readonly LiveReport[]): LiveAlert[] {
  const out: LiveAlert[] = [];
  const perHour = periodLives
    .filter((l) => l.channel === live.channel)
    .map((l) => l.kpis.revenuePerHourCents)
    .filter((x): x is number => x !== null);
  const now = live.kpis.revenuePerHourCents;
  if (now !== null && perHour.length > 1) {
    const mean = average(perHour);
    if (mean > 0 && now < ALERT_THRESHOLDS.belowAverageShare * mean)
      out.push({ id: 'below_average', ratio: now / mean });
  }
  const rate = live.kpis.cancelRate;
  if (live.cancellationsKnown && rate !== null && rate > ALERT_THRESHOLDS.cancelRate)
    out.push({ id: 'high_cancellations', rate });
  return out;
}

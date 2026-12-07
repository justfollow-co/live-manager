/** Paramètres du moteur (docs/03), à un seul endroit. */
export const PARAMS = {
  /** Deux commandes de live séparées de plus de 45 min = deux sessions (§3). */
  sessionGapMs: 45 * 60_000,
  /** En dessous, ce n'est pas une session (§3). */
  sessionMinOrders: 5,
  /** Sans origine des commandes (vieil export) : toutes les commandes, seuil relevé (§3). */
  sessionMinOrdersWithoutSource: 8,
  /** Une session qui démarre avant 5 h appartient à la veille (§3). */
  liveDayCutoffMs: 5 * 3_600_000,
  /** Prix de revente et marge : 30 derniers jours de vente… (§12.4) */
  marginWindowMs: 30 * 86_400_000,
  /** …ou depuis le début s'il y a moins de 10 pièces dans la fenêtre. */
  marginMinPieces: 10,
  /** Proposition de rattachement : similarité de trigrammes du nom (§12.3). */
  linkSimilarityThreshold: 0.45,
  linkMaxProposals: 3,
  /** Rupture probable : ventes moyennes par jour de live sur les 7 derniers jours (§8). */
  stockoutWindowMs: 7 * 86_400_000,
} as const;

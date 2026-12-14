/**
 * Moteur de calcul de Live Manager : fonctions pures, sans React, Next, base de données ni API propre à Node.
 * Tourne à l'identique dans le navigateur et sur le serveur (CLAUDE.md, règle 2).
 */

// Modèle commun
export * from './model/schemas';

// Canaux
export type {
  AdapterImport,
  ApiRequest,
  ApiResponse,
  ApiRoute,
  ChannelAdapter,
  ChannelApi,
  ChannelCapabilities,
  ChannelHue,
  ConnectTutorial,
  FileKind,
  ParseContext,
  SyncCursor,
  TutorialStep,
} from './channels/types';
export { adapterFor, channelAdapters } from './channels/registry';

// Fichiers et erreurs
export { probeOf, readTabularFile } from './files/read';
export type { FileFormat, FileProbe, ParsedFile, Table } from './files/read';
export { sha256Hex } from './files/hash';
export { ImportError, isImportError } from './errors';
export { messagesFr } from './messages/fr';
export type { ErrorCode, WarningCode } from './messages/fr';

// Import, fusion, commandes
export { importApiResponses, importFile } from './engine/import';
export { mergeImports } from './engine/merge';
export type { MergedData } from './engine/merge';
export { buildOrders } from './engine/orders';
export type { Order } from './engine/orders';

// Valeurs
export { parseMoney } from './values/money';
export type { ParsedMoney } from './values/money';
export {
  formatInTimeZone,
  localDateInTimeZone,
  parseSlashDate,
  parseUsDateTime,
  zonedTimeToInstant,
} from './values/dates';
export type { LocalDate } from './values/dates';
export { applyBps, divRound, mulDivRound, perUnit, ratio, roundCents } from './values/rounding';

// Réglages de la boutique et catalogue
export * from './model/settings';

// Calculs (docs/03 §3 à §10, §12)
export { analyze } from './engine/analyze';
export type { Analysis } from './engine/analyze';
export { buildSessions, detectSessions } from './engine/sessions';
export type { Session, SessionResult } from './engine/sessions';
export { computeKpis, firstOrderOfBuyer, splitVariation } from './engine/kpis';
export type { Kpis, KpiOptions } from './engine/kpis';
export { liveReports } from './engine/lives';
export type { LiveReport, LivesResult, SessionReport } from './engine/lives';
export { liveResults } from './engine/live-result';
export type { LiveAdsStatus, LiveResult } from './engine/live-result';
export { CostResolver, costFromPurchasePrice, purchasePriceOn } from './engine/costs';
export type { CostSource, LineCost } from './engine/costs';
export {
  detectReturns,
  indexOrders,
  returnedToStock,
  settledByOrder,
  settledByOrderLine,
  settledExAds,
} from './engine/settlements';
export type { ReturnedPiece, SettledAmounts } from './engine/settlements';
export { articleReports, listingReports } from './engine/products';
export type { FeeEstimate, ProductReport } from './engine/products';
export {
  adsSpend,
  estimatePending,
  feeEstimates,
  financeReport,
  latestAdsCumulative,
  pendingBase,
} from './engine/finance';
export type {
  AdsSource,
  ChannelFinance,
  FinanceInput,
  FinanceReport,
  PendingFeeSource,
  ResultUnavailableReason,
} from './engine/finance';
export { stockReports } from './engine/stock';
export type { StockReport } from './engine/stock';
export { adsCumulativeAt, adsForPeriod, allocateAds, decreasingAdsEntry } from './engine/ads';
export {
  acceptProposal,
  candidatesFor,
  linkListings,
  mergeVariants,
  normalizeName,
  normalizeSku,
  openProposals,
  refuseProposal,
  trigramSimilarity,
} from './engine/articles';
export type { LinkCandidate, LinkProposal, LinkResult } from './engine/articles';
export { PARAMS } from './engine/params';

// Constats automatiques (docs/03 §10)
export {
  ALERT_THRESHOLDS,
  channelInsights,
  INSIGHT_RULES,
  INSIGHT_THRESHOLDS,
  liveAlerts,
  liveInsights,
} from './insights/rules';
export type { Insight, InsightId, InsightInput, LiveAlert } from './insights/rules';

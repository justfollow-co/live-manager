import type { ApiRoute, FileKind } from '../types';

export const CHANNEL_ID = 'whatnot';
export const CHANNEL_LABEL = 'Whatnot';

/** Import par l'API (connexion par clé, docs/02c) : ses commandes donnent la couverture des annulations. */
export const API_KIND: FileKind = { id: 'whatnot.api', role: 'orders', source: 'api' };
/** Rapport financier en CSV (docs/02c §3), tel que l'API le fournit : secours, et source des frais. */
export const REPORT_KIND: FileKind = {
  id: 'whatnot.financial_report',
  role: 'settlements',
  source: 'file',
};

/** Autorisations à cocher, pas une de plus (docs/02c §1). */
export const REQUIRED_SCOPES = [
  'read:orders',
  'read:shows',
  'read:reports',
  'write:reports',
  'read:inventory',
] as const;

/**
 * Routes appelables (docs/02c §2) : liste fermée, seule écriture `POST /reports`. `GET /reports` (liste) et
 * toute autre route sont refusés par le client des services.
 */
export const ALLOWED_ROUTES: readonly ApiRoute[] = [
  { method: 'GET', template: '/users/me' },
  { method: 'GET', template: '/orders' },
  { method: 'GET', template: '/orders/{order_id}/items' },
  { method: 'GET', template: '/shows' },
  { method: 'GET', template: '/analytics/shows/{show_id}' },
  { method: 'POST', template: '/reports' },
  { method: 'GET', template: '/reports/{report_id}' },
  { method: 'GET', template: '/products' },
  { method: 'GET', template: '/products/{product_id}/variants' },
];

/** Colonnes du rapport financier (docs/02c §3), en minuscules telles que l'API les donne. */
export const REPORT_COLUMNS = {
  completedAt: 'transaction_completed_at_utc',
  placedAt: 'order_placed_at_utc',
  type: 'transaction_type',
  orderId: 'order_id',
  listingTitle: 'listing_title',
  buyFormat: 'buy_format',
  quantity: 'quantity_sold',
  sku: 'sku',
  livestreamId: 'livestream_id',
  currency: 'transaction_currency',
  amount: 'transaction_amount',
  originalPrice: 'original_item_price',
  couponCost: 'coupon_cost',
  postCouponPrice: 'post_coupon_price',
  shippingCharge: 'seller_shipping_charge',
  commissionFee: 'commission_fee',
  commissionTax: 'commission_tax',
  processingFee: 'processing_fee',
  processingFeeTax: 'processing_fee_tax',
  ledgerId: 'ledger_transaction_id',
} as const;

/** Colonnes sans lesquelles le rapport ne se lit pas. */
export const REQUIRED_REPORT_COLUMNS = [
  REPORT_COLUMNS.completedAt,
  REPORT_COLUMNS.type,
  REPORT_COLUMNS.orderId,
  REPORT_COLUMNS.amount,
  REPORT_COLUMNS.ledgerId,
] as const;

/** En-têtes qui reconnaissent le rapport (docs/02c §3). */
export const REPORT_SIGNATURE = [
  REPORT_COLUMNS.completedAt,
  REPORT_COLUMNS.type,
  REPORT_COLUMNS.amount,
  REPORT_COLUMNS.ledgerId,
  REPORT_COLUMNS.livestreamId,
  REPORT_COLUMNS.commissionFee,
] as const;

/**
 * Colonnes de montant gardées sous leur nom d'origine (`components`). Jamais lues : `buyer_name`,
 * `buyer_state`, `transaction_message` (pseudo de l'acheteuse sur un pourboire), `shipment_id` (docs/02c §3).
 */
export const REPORT_AMOUNT_COLUMNS = [
  REPORT_COLUMNS.amount,
  'buyer_paid',
  REPORT_COLUMNS.originalPrice,
  REPORT_COLUMNS.couponCost,
  REPORT_COLUMNS.postCouponPrice,
  REPORT_COLUMNS.shippingCharge,
  REPORT_COLUMNS.commissionFee,
  REPORT_COLUMNS.commissionTax,
  REPORT_COLUMNS.processingFee,
  REPORT_COLUMNS.processingFeeTax,
  'cost_of_goods',
] as const;

/** Types de transaction du rapport (docs/02c §3). */
export const TRANSACTION = {
  earnings: 'ORDER_EARNINGS',
  shippingCharge: 'SHIPPING_CHARGE',
  carrierAdjustment: 'CARRIER_ADJUSTMENT',
  carrierAdjustmentRefund: 'CARRIER_ADJUSTMENT_REFUND',
  refund: 'ORDER_REFUND',
  refundShipping: 'ORDER_REFUND_SHIPPING_COSTS',
  appealedRefund: 'APPEALED_ORDER_REFUND',
  appealedRefundShipping: 'APPEALED_ORDER_REFUND_SHIPPING_COSTS',
  tip: 'TIP',
} as const;

/** Date sentinelle de `order_placed_at_utc` sur un pourboire (docs/02c §3) : pas de commande. */
export const EPOCH_SENTINEL = '1970-01-01';

/** Rythme de synchronisation (docs/02c §4). */
export const SYNC = {
  pageSize: 50,
  /** Les commandes des 30 derniers jours sont toujours relues : un statut peut changer. */
  rereadOrdersMs: 30 * 86_400_000,
  /** Fenêtre d'un rapport financier : une semaine à la première synchronisation, 8 jours ensuite. */
  firstReportWindowMs: 7 * 86_400_000,
  rollingReportWindowMs: 8 * 86_400_000,
  /** Un rapport par jour au plus. */
  reportEveryMs: 86_400_000,
  reportPollMs: 5_000,
  /** 24 interrogations de 5 s : 2 minutes, puis reprise à la synchronisation suivante. */
  reportMaxPolls: 24,
  /** Statuts de live demandés : le défaut de l'API est `scheduled` (docs/02c §2). */
  showStatuses: ['ended', 'live', 'stopped'] as const,
} as const;

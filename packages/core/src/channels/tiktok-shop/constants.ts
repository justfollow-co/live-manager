import type { FileKind } from '../types';

export const CHANNEL_ID = 'tiktok_shop';
export const CHANNEL_LABEL = 'TikTok Shop';

export const ORDERS_KIND: FileKind = { id: 'tiktok_shop.orders', role: 'orders', source: 'file' };
export const FINANCE_KIND: FileKind = {
  id: 'tiktok_shop.finance',
  role: 'settlements',
  source: 'file',
};

/** Colonnes de l'export des commandes (docs/02 §1.2) que le lecteur utilise. */
export const ORDER_COLUMNS = {
  orderId: 'Order ID',
  status: 'Order Status',
  cancelType: 'Cancelation/Return Type',
  skuId: 'SKU ID',
  sellerSku: 'Seller SKU',
  productName: 'Product Name',
  variation: 'Variation',
  quantity: 'Quantity',
  unitPrice: 'SKU Unit Original Price',
  subtotalBefore: 'SKU Subtotal Before Discount',
  platformDiscount: 'SKU Platform Discount',
  sellerDiscount: 'SKU Seller Discount',
  linePaid: 'SKU Subtotal After Discount',
  shippingPaid: 'Shipping Fee After Discount',
  shippingOriginal: 'Original Shipping Fee',
  shippingSellerDiscount: 'Shipping Fee Seller Discount',
  shippingPlatformDiscount: 'Shipping Fee Platform Discount',
  orderAmount: 'Order Amount',
  createdTime: 'Created Time',
  paidTime: 'Paid Time',
  shippedTime: 'Shipped Time',
  deliveredTime: 'Delivered Time',
  cancelledTime: 'Cancelled Time',
  cancelBy: 'Cancel By',
  cancelReason: 'Cancel Reason',
  buyerUsername: 'Buyer Username',
  country: 'Country',
  region: 'Region',
  state: 'State',
  paymentMethod: 'Payment Method',
  packageId: 'Package ID',
  orderChannel: 'Order Channel',
  creatorHandle: 'Creator Handle',
} as const;

/** Sans elles, la lecture s'arrête et nomme la colonne manquante. */
export const REQUIRED_ORDER_COLUMNS = [
  ORDER_COLUMNS.orderId,
  ORDER_COLUMNS.status,
  ORDER_COLUMNS.skuId,
  ORDER_COLUMNS.productName,
  ORDER_COLUMNS.quantity,
  ORDER_COLUMNS.subtotalBefore,
  ORDER_COLUMNS.linePaid,
  ORDER_COLUMNS.shippingPaid,
  ORDER_COLUMNS.orderAmount,
  ORDER_COLUMNS.createdTime,
] as const;

/** En-têtes caractéristiques d'un export de commandes : il suffit d'en trouver la plupart pour le reconnaître. */
export const ORDER_SIGNATURE = [
  'Order ID',
  'Order Status',
  'SKU ID',
  'Seller SKU',
  'Product Name',
  'SKU Subtotal After Discount',
  'Order Amount',
  'Created Time',
  'Paid Time',
] as const;

export const FINANCE_SHEETS = {
  details: 'Order details',
  statements: 'Statements',
  payments: 'Payments',
} as const;

export const FINANCE_COLUMNS = {
  statementDate: 'Statement date',
  statementId: 'Statement ID',
  paymentId: 'Payment ID',
  status: 'Status',
  currency: 'Currency',
  type: 'Type',
  referenceId: 'Order/adjustment ID',
  skuId: 'SKU ID',
  quantity: 'Quantity',
  orderCreatedDate: 'Order created date',
  totalSettlement: 'Total settlement amount',
  adjustmentReason: 'Adjustment reason',
  netSales: 'Net sales',
  grossSales: 'Subtotal before discounts',
  grossSalesRefund: 'Refund subtotal before seller discounts',
  shipping: 'Shipping',
  customerShippingFee: 'Customer shipping fee',
  refundedCustomerShippingFee: 'Refunded customer shipping fee',
  fees: 'Fees',
  commission: 'TikTok Shop commission fee',
  smartPromotionFeeTax: 'Smart Promotion fee tax',
  /** Publicité GMV Max prélevée sur les versements (facultative : absente, 0). */
  adsFee: 'GMV Max ad fee',
  adjustments: 'Adjustment amount',
  customerPayment: 'Customer payment',
  customerRefund: 'Customer refund',
  platformDiscounts: 'Platform discounts',
  platformDiscountsRefund: 'Platform discounts refund',
} as const;

export const REQUIRED_FINANCE_COLUMNS = [
  FINANCE_COLUMNS.statementDate,
  FINANCE_COLUMNS.statementId,
  FINANCE_COLUMNS.type,
  FINANCE_COLUMNS.referenceId,
  FINANCE_COLUMNS.skuId,
  FINANCE_COLUMNS.quantity,
  FINANCE_COLUMNS.totalSettlement,
  // Postes lus par le moteur (en gras dans docs/02 §2.2) : absents, la lecture s'arrête plutôt que de compter 0.
  FINANCE_COLUMNS.netSales,
  FINANCE_COLUMNS.grossSales,
  FINANCE_COLUMNS.grossSalesRefund,
  FINANCE_COLUMNS.shipping,
  FINANCE_COLUMNS.customerShippingFee,
  FINANCE_COLUMNS.fees,
  FINANCE_COLUMNS.commission,
  FINANCE_COLUMNS.adjustments,
  FINANCE_COLUMNS.customerPayment,
  FINANCE_COLUMNS.customerRefund,
  FINANCE_COLUMNS.platformDiscounts,
  FINANCE_COLUMNS.platformDiscountsRefund,
] as const;

export const REQUIRED_STATEMENT_COLUMNS = [
  'Statement ID',
  'Statement date',
  'Total settlement amount',
] as const;
export const REQUIRED_PAYMENT_COLUMNS = ['Payment ID', 'Payment amount', 'Status'] as const;

/** Colonnes de `Order details` qui ne sont pas des montants : exclues des postes (`components`). */
export const FINANCE_NON_AMOUNT_COLUMNS = new Set<string>([
  'Statement date',
  'Statement ID',
  'Payment ID',
  'Status',
  'Currency',
  'Type',
  'Order/adjustment ID',
  'SKU ID',
  'Quantity',
  'Product name',
  'SKU name',
  'Order created date',
  'Order delivery date',
  'Adjustment reason',
  'Related order ID',
  'Estimated chargeable package weight',
  'Chargeable package weight',
  'Collection methods',
  'Delivery option',
  'Mode of TikTok Shop shipping fee discount to customer',
]);

/** Valeur de `Type` d'une ligne de commande dans les relevés. */
export const FINANCE_ORDER_TYPE = 'Order';
/** Statut d'un versement effectué. */
export const PAYOUT_PAID_STATUS = 'Paid';
/** Valeur de `Cancelation/Return Type` d'une annulation (non traduite, docs/02 §1.4). */
export const CANCEL_TYPE = 'Cancel';

/** `Order Channel` → origine commune de la commande. */
export const ORDER_SOURCES: Readonly<Record<string, 'live' | 'listing' | 'video'>> = {
  LIVE: 'live',
  'Product cards': 'listing',
  Videos: 'video',
};

/**
 * Noms de pays vus dans les exports (non normalisés, docs/02 §1.5) → code ISO.
 * Un nom inconnu garde son libellé d'origine et un code `null` : jamais de code deviné.
 */
export const COUNTRY_CODES: Readonly<Record<string, string>> = {
  France: 'FR',
  Francia: 'FR',
  Belgium: 'BE',
  België: 'BE',
  Nederland: 'NL',
};

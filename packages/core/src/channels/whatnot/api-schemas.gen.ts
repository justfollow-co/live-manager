// Fichier généré par `pnpm whatnot:types` depuis reference/whatnot-openapi.json
// (version 2.0.0). Ne pas modifier à la main : regénérer.
import { z } from 'zod';

/** OpenAPI : `Media`. */
export const MediaSchema = z.object({
  id: z.string().nullable().optional(),
  url: z.string(),
  alt: z.string().nullable().optional(),
});
export type Media = z.infer<typeof MediaSchema>;

/** OpenAPI : `User`. */
export const UserSchema = z.object({
  id: z.string(),
  username: z.string(),
  display_name: z.string().nullable(),
  image: MediaSchema.nullable(),
  seller_currency: z.string(),
  country_code: z.string().nullable(),
  can_go_live: z.boolean(),
});
export type User = z.infer<typeof UserSchema>;

/** OpenAPI : `OrderStatus`. */
export const OrderStatusSchema = z.enum(["pending", "pending_fulfillment", "completed", "cancelled", "failed"]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

/** OpenAPI : `OrderTransactionType`. */
export const OrderTransactionTypeSchema = z.enum(["buy_it_now", "auction", "giveaway", "other"]);
export type OrderTransactionType = z.infer<typeof OrderTransactionTypeSchema>;

/** OpenAPI : `UserSummary`. */
export const UserSummarySchema = z.object({
  id: z.string(),
  username: z.string(),
  display_name: z.string().nullable(),
});
export type UserSummary = z.infer<typeof UserSummarySchema>;

/** OpenAPI : `Money`. */
export const MoneySchema = z.object({
  amount: z.string(),
  currency: z.string(),
});
export type Money = z.infer<typeof MoneySchema>;

/** OpenAPI : `FixedPriceDiscount`. */
export const FixedPriceDiscountSchema = z.object({
  type: z.literal("fixed_price"),
  amount: MoneySchema,
});
export type FixedPriceDiscount = z.infer<typeof FixedPriceDiscountSchema>;

/** OpenAPI : `PercentageDiscount`. */
export const PercentageDiscountSchema = z.object({
  type: z.literal("percentage"),
  amount: MoneySchema,
});
export type PercentageDiscount = z.infer<typeof PercentageDiscountSchema>;

/** OpenAPI : `OrderAmounts`. */
export const OrderAmountsSchema = z.object({
  subtotal: MoneySchema,
  shipping: MoneySchema,
  tax: MoneySchema,
  applied_discount: z.union([FixedPriceDiscountSchema, PercentageDiscountSchema]).nullable(),
  total: MoneySchema,
});
export type OrderAmounts = z.infer<typeof OrderAmountsSchema>;

/** OpenAPI : `Order`. */
export const OrderSchema = z.object({
  id: z.string(),
  url: z.string().nullable(),
  status: OrderStatusSchema,
  show_id: z.string().nullable(),
  transaction_type: OrderTransactionTypeSchema.nullable(),
  buyer: UserSummarySchema.nullable(),
  amounts: OrderAmountsSchema,
  created_at: z.string().nullable(),
  updated_at: z.string().nullable(),
  cancelled_at: z.string().nullable(),
});
export type Order = z.infer<typeof OrderSchema>;

/** OpenAPI : `PageResponse_Order_`. */
export const PageResponseOrderSchema = z.object({
  data: z.array(OrderSchema),
  next_cursor: z.string().nullable(),
});
export type PageResponseOrder = z.infer<typeof PageResponseOrderSchema>;

/** OpenAPI : `PurchasedItem`. */
export const PurchasedItemSchema = z.object({
  title: z.string(),
  description: z.string().nullable(),
  sku: z.string().nullable(),
});
export type PurchasedItem = z.infer<typeof PurchasedItemSchema>;

/** OpenAPI : `OrderItem`. */
export const OrderItemSchema = z.object({
  id: z.string(),
  order_id: z.string(),
  product_id: z.string().nullable(),
  variant_id: z.string().nullable(),
  product_external_id: z.string().nullable(),
  variant_external_id: z.string().nullable(),
  purchased_item: PurchasedItemSchema.nullable(),
  quantity: z.number().int(),
  unit_price: MoneySchema,
  price_includes_tax: z.boolean().nullable(),
  shipment_id: z.string().nullable(),
});
export type OrderItem = z.infer<typeof OrderItemSchema>;

/** OpenAPI : `PageResponse_OrderItem_`. */
export const PageResponseOrderItemSchema = z.object({
  data: z.array(OrderItemSchema),
  next_cursor: z.string().nullable(),
});
export type PageResponseOrderItem = z.infer<typeof PageResponseOrderItemSchema>;

/** OpenAPI : `ShowStatus`. */
export const ShowStatusSchema = z.enum(["scheduled", "live", "stopped", "ended", "cancelled"]);
export type ShowStatus = z.infer<typeof ShowStatusSchema>;

/** OpenAPI : `ShowVisibility`. */
export const ShowVisibilitySchema = z.enum(["public", "private"]);
export type ShowVisibility = z.infer<typeof ShowVisibilitySchema>;

/** OpenAPI : `Show`. */
export const ShowSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  description: z.string().nullable(),
  status: ShowStatusSchema,
  visibility: ShowVisibilitySchema,
  scheduled_start_at: z.string().nullable(),
  ended_at: z.string().nullable(),
  thumbnail: MediaSchema.nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type Show = z.infer<typeof ShowSchema>;

/** OpenAPI : `PageResponse_Show_`. */
export const PageResponseShowSchema = z.object({
  data: z.array(ShowSchema),
  next_cursor: z.string().nullable(),
});
export type PageResponseShow = z.infer<typeof PageResponseShowSchema>;

/** OpenAPI : `ShowAnalyticsStatus`. */
export const ShowAnalyticsStatusSchema = z.enum(["WILL_NOT_BE_CALCULATED", "NOT_ENDED", "PENDING", "GENERATED"]);
export type ShowAnalyticsStatus = z.infer<typeof ShowAnalyticsStatusSchema>;

/** OpenAPI : `ShowAnalytics`. */
export const ShowAnalyticsSchema = z.object({
  show_id: z.string(),
  title: z.string(),
  start_time: z.string(),
  started_by_username: z.string().nullable(),
  calculation_status: ShowAnalyticsStatusSchema.nullable(),
  sales: MoneySchema.nullable(),
  estimated_earnings: MoneySchema.nullable(),
  orders_count: z.number().int().nullable(),
  average_order_value: MoneySchema.nullable(),
  giveaway_orders_count: z.number().int().nullable(),
  giveaway_spend: MoneySchema.nullable(),
  show_impression_count: z.number().int().nullable(),
  show_clickthrough_rate: z.number().nullable(),
  buyers_count: z.number().int().nullable(),
  first_time_buyers_count: z.number().int().nullable(),
  returning_buyers_count: z.number().int().nullable(),
  giveaway_winners_count: z.number().int().nullable(),
  first_time_giveaway_winners_count: z.number().int().nullable(),
  returning_giveaway_winners_count: z.number().int().nullable(),
  buyer_shares_count: z.number().int().nullable(),
  stream_minutes: z.number().int().nullable(),
  max_concurrent_viewers: z.number().int().nullable(),
  total_views: z.number().int().nullable(),
  distinct_viewers_count: z.number().int().nullable(),
  average_rating: z.number().nullable(),
});
export type ShowAnalytics = z.infer<typeof ShowAnalyticsSchema>;

/** OpenAPI : `ReportType`. */
export const ReportTypeSchema = z.enum(["seller_financial_report", "analytics_overview_report", "analytics_livestreams_report"]);
export type ReportType = z.infer<typeof ReportTypeSchema>;

/** OpenAPI : `ReportStatus`. */
export const ReportStatusSchema = z.enum(["pending", "in_progress", "completed", "failed", "cancelled"]);
export type ReportStatus = z.infer<typeof ReportStatusSchema>;

/** OpenAPI : `FinancialReportParameters`. */
export const FinancialReportParametersSchema = z.object({
  report_type: z.literal("seller_financial_report"),
  start_date: z.string().nullable().optional(),
  end_date: z.string().nullable().optional(),
});
export type FinancialReportParameters = z.infer<typeof FinancialReportParametersSchema>;

/** OpenAPI : `AnalyticsOverviewReportParameters`. */
export const AnalyticsOverviewReportParametersSchema = z.object({
  report_type: z.literal("analytics_overview_report"),
  start_at: z.string(),
  end_at: z.string(),
});
export type AnalyticsOverviewReportParameters = z.infer<typeof AnalyticsOverviewReportParametersSchema>;

/** OpenAPI : `ShowStartTimeRange`. */
export const ShowStartTimeRangeSchema = z.object({
  start: z.string(),
  end: z.string().nullable().optional(),
});
export type ShowStartTimeRange = z.infer<typeof ShowStartTimeRangeSchema>;

/** OpenAPI : `MatchingShowsFilter`. */
export const MatchingShowsFilterSchema = z.object({
  title: z.string().nullable().optional(),
  start_time: ShowStartTimeRangeSchema.nullable().optional(),
});
export type MatchingShowsFilter = z.infer<typeof MatchingShowsFilterSchema>;

/** OpenAPI : `SpecificShows`. */
export const SpecificShowsSchema = z.object({
  show_ids: z.array(z.string()),
});
export type SpecificShows = z.infer<typeof SpecificShowsSchema>;

/** OpenAPI : `LivestreamsReportParameters`. */
export const LivestreamsReportParametersSchema = z.object({
  report_type: z.literal("analytics_livestreams_report"),
  all_matching: MatchingShowsFilterSchema.nullable().optional(),
  specific_shows: SpecificShowsSchema.nullable().optional(),
});
export type LivestreamsReportParameters = z.infer<typeof LivestreamsReportParametersSchema>;

/** OpenAPI : `Report`. */
export const ReportSchema = z.object({
  id: z.string(),
  report_type: ReportTypeSchema,
  status: ReportStatusSchema,
  report_parameters: z.union([FinancialReportParametersSchema, AnalyticsOverviewReportParametersSchema, LivestreamsReportParametersSchema]).nullable(),
  report_url: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type Report = z.infer<typeof ReportSchema>;

/** OpenAPI : `GenerateReportRequest`. */
export const GenerateReportRequestSchema = z.object({
  report_parameters: z.union([FinancialReportParametersSchema, AnalyticsOverviewReportParametersSchema, LivestreamsReportParametersSchema]),
});
export type GenerateReportRequest = z.infer<typeof GenerateReportRequestSchema>;

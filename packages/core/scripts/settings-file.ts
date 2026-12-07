import { catalogSchema, shopSettingsSchema } from '../src/model/settings';
import type { Catalog, ShopSettings } from '../src/model/settings';
import { zonedTimeToInstant } from '../src/values/dates';

/**
 * Lecture du `settings.json` d'un dossier d'exports (format de `fixtures/settings.json`, montants en euros)
 * vers les réglages et le catalogue du moteur (centimes, points de base). Outil de développement : l'application
 * stocke ces réglages en base. Le catalogue de ce format connaît les fiches TikTok Shop par leur `sku_id`.
 */
export interface SettingsFile {
  timezone: string;
  currency: string;
  vat: { registered: boolean; rate: number; purchase_prices_include_vat?: boolean };
  packaging_cost_per_order: number;
  returns_back_to_stock?: boolean;
  ads_gmv_max_entries?: { date: string; cumulative_total: number }[];
  manual_fees?: Record<string, { rate: number; fixed_per_order?: number }>;
  catalog: {
    sku_id: string;
    seller_sku?: string | null;
    product_name?: string;
    variation?: string | null;
    purchase_price_ht?: number | null;
    stock_initial?: number | null;
    stock_date?: string | null;
  }[];
}

const TIKTOK = 'tiktok_shop';
const euros = (x: number) => Math.round(x * 100);

export function shopSettingsFrom(file: SettingsFile): ShopSettings {
  return shopSettingsSchema.parse({
    timeZone: file.timezone,
    currency: file.currency,
    vat: {
      registered: file.vat.registered,
      rateBps: Math.round(file.vat.rate * 10_000),
      purchasePricesIncludeVat: file.vat.purchase_prices_include_vat ?? false,
    },
    packagingCostPerOrderCents: euros(file.packaging_cost_per_order),
    returnsBackToStock: file.returns_back_to_stock ?? true,
    ads: {
      [TIKTOK]: (file.ads_gmv_max_entries ?? []).map((e) => ({
        on: e.date,
        cumulativeCents: euros(e.cumulative_total),
      })),
    },
    manualFees: Object.fromEntries(
      Object.entries(file.manual_fees ?? {}).map(([channel, f]) => [
        channel,
        { rateBps: Math.round(f.rate * 10_000), fixedPerOrderCents: euros(f.fixed_per_order ?? 0) },
      ]),
    ),
  });
}

/** `2026-11-18T00:00:00` (heure locale de la boutique) → instant. */
function localDateTime(value: string, timeZone: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
  if (!m) throw new Error(`date invalide : ${value}`);
  const n = (i: number) => Number(m[i] ?? 0);
  return zonedTimeToInstant(
    { year: n(1), month: n(2), day: n(3), hour: n(4), minute: n(5), second: n(6) },
    timeZone,
  );
}

/** Une ligne du catalogue = une variante d'article, rattachée à sa fiche TikTok Shop par la référence. */
export function catalogFrom(file: SettingsFile): Catalog {
  return catalogSchema.parse({
    variants: file.catalog.map((c) => ({
      id: `v_${c.sku_id}`,
      articleId: `a_${c.product_name ?? c.sku_id}`,
      name: c.product_name ?? '',
      variation: c.variation ?? null,
      sellerSku: c.seller_sku ?? null,
      purchasePrices:
        c.purchase_price_ht === null || c.purchase_price_ht === undefined
          ? []
          : [{ from: null, cents: euros(c.purchase_price_ht) }],
      stockStart:
        c.stock_initial === null || c.stock_initial === undefined || !c.stock_date
          ? null
          : { qty: c.stock_initial, at: localDateTime(c.stock_date, file.timezone) },
      stockEvents: [],
    })),
    links: file.catalog.map((c) => ({
      channel: TIKTOK,
      listingKey: c.sku_id,
      variantId: `v_${c.sku_id}`,
      how: 'sku',
    })),
    refusals: [],
  });
}

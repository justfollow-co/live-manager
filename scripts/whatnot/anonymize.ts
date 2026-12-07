import Papa from 'papaparse';
import { decodedId, encodeId, UUID } from './ids';

/**
 * Anonymisation des réponses de l'API Whatnot avant écriture dans `fixtures/whatnot/api/` (CLAUDE.md règle 4).
 *
 * - Par liste blanche : seuls les champs connus de l'OpenAPI sont recopiés ; un champ inconnu est retiré et son
 *   nom (jamais sa valeur) est noté pour le constat.
 * - Identifiants remplacés par des pseudonymes stables et **de même forme** : chiffres → autant de chiffres,
 *   base64 de `Order:123` → base64 de `Order:<faux numéro>` (et `123` seul → le même faux numéro), uuid → uuid,
 *   sinon `order_0001`. Une même valeur d'origine donne le même pseudonyme partout (commande, ligne, rapport) :
 *   les rapprochements, et leurs différences de format, restent vérifiables.
 * - Pseudos, noms, URL (signées ou non), descriptions libres et vignettes retirés ; titres de lives remplacés
 *   sur demande. Montants, dates, statuts, quantités, références (SKU) et titres d'articles gardés.
 * - Un dernier passage remplace toute occurrence d'un texte sensible connu, d'une adresse e-mail ou d'un numéro
 *   de téléphone dans les chaînes restantes.
 *
 * La table des pseudonymes n'est jamais écrite.
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Obj = Record<string, unknown>;

export const REMOVED_URL = 'https://example.invalid/retire';

export interface AnonymizeOptions {
  hideShowTitles: boolean;
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
/** Numéros de téléphone écrits à la française ou en international (pas les dates, montants ni codes EAN). */
const PHONE = /(?:\+|\b00)\d{2}[ .-]?\d(?:[ .-]?\d{2}){4}\b|\b0[1-9](?:[ .-]?\d{2}){4}\b/g;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Occurrence d'un texte entier, pas d'un morceau de mot. */
export const wholeWord = (s: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(s)}(?![\\p{L}\\p{N}_])`, 'gu');

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const prim = (v: unknown): Json =>
  v === null || typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string' ? v : null;

export class Anonymizer {
  private readonly ids = new Map<string, string>();
  private readonly counters = new Map<string, number>();
  /** Numéro d'origine → faux numéro, partagé entre `123` et le base64 de `Order:123`. */
  private readonly numbers = new Map<string, string>();
  private readonly titles = new Map<string, string>();
  private readonly sensitive = new Set<string>();
  /** Champs inconnus rencontrés, par type d'objet (noms seulement). */
  readonly unknownFields = new Map<string, Set<string>>();

  constructor(private readonly options: AnonymizeOptions) {}

  private next(counter: string): number {
    const n = (this.counters.get(counter) ?? 0) + 1;
    this.counters.set(counter, n);
    return n;
  }

  private fakeNumber(digits: string): string {
    const known = this.numbers.get(digits);
    if (known) return known;
    const n = String(this.next('#'));
    const fake = digits.length > n.length ? `9${n.padStart(digits.length - 1, '0')}` : n;
    this.numbers.set(digits, fake);
    return fake;
  }

  /** Pseudonyme stable et de même forme ; le type ne sert qu'au préfixe d'un identifiant sans forme connue. */
  pseudonym(kind: string, value: unknown): string | null {
    if (value === null || value === undefined || value === '') return null;
    const original = String(value);
    const known = this.ids.get(original);
    if (known) return known;
    const decoded = decodedId(original);
    let id: string;
    if (decoded) id = encodeId(decoded.type, this.fakeNumber(decoded.number));
    else if (/^\d+$/.test(original)) id = this.fakeNumber(original);
    else if (UUID.test(original))
      id = `00000000-0000-4000-8000-${String(this.next('uuid')).padStart(12, '0')}`;
    else id = `${kind}_${String(this.next(kind)).padStart(4, '0')}`;
    this.ids.set(original, id);
    return id;
  }

  /** Valeurs d'origine remplacées (identifiants et numéros) : pour vérifier qu'aucune ne sort. */
  originals(): string[] {
    return [...this.ids.keys(), ...this.numbers.keys()];
  }

  /**
   * Texte à ne jamais laisser passer (pseudo, nom affiché, titre masqué). Un texte sans lettre, ou de moins de
   * 3 caractères, n'est pas retenu : le chercher abîmerait des montants et des dates.
   */
  markSensitive(value: unknown): void {
    if (typeof value !== 'string') return;
    const s = value.trim();
    if (s.length >= 3 && /\p{L}/u.test(s)) this.sensitive.add(s);
  }

  sensitiveValues(): readonly string[] {
    return [...this.sensitive];
  }

  /** Remplace les textes sensibles connus ; `patterns` : aussi les e-mails et numéros de téléphone. */
  scrub(text: string, patterns = true): string {
    let out = text;
    for (const s of [...this.sensitive].sort((a, b) => b.length - a.length))
      out = out.replace(wholeWord(s), '[retiré]');
    return patterns ? out.replace(EMAIL, '[e-mail retiré]').replace(PHONE, '[numéro retiré]') : out;
  }

  private text(v: unknown): Json {
    const s = str(v);
    return s === null ? prim(v) : this.scrub(s);
  }

  private freeText(v: unknown): Json {
    const s = str(v);
    if (s === null) return prim(v);
    return s.length ? `[texte retiré : ${s.length} caractères]` : '';
  }

  private url(v: unknown): Json {
    return str(v) ? REMOVED_URL : null;
  }

  private note(type: string, o: Obj, known: readonly string[]): void {
    for (const k of Object.keys(o)) {
      if (known.includes(k)) continue;
      const set = this.unknownFields.get(type) ?? new Set<string>();
      set.add(k);
      this.unknownFields.set(type, set);
    }
  }

  private money(v: unknown): Json {
    if (!isObj(v)) return null;
    this.note('Money', v, ['amount', 'currency']);
    return { amount: prim(v.amount), currency: prim(v.currency) };
  }

  private media(v: unknown): Json {
    if (!isObj(v)) return null;
    this.note('Media', v, ['id', 'url', 'alt']);
    return { id: null, url: this.url(v.url), alt: null };
  }

  private showTitle(showId: unknown, title: unknown): Json {
    if (!this.options.hideShowTitles) return this.text(title);
    this.markSensitive(title);
    const key = String(showId ?? '');
    const known = this.titles.get(key);
    if (known) return known;
    const name = `Live ${this.titles.size + 1}`;
    this.titles.set(key, name);
    return name;
  }

  user(v: unknown): Json {
    if (!isObj(v)) return null;
    this.note('User', v, [
      'id',
      'username',
      'display_name',
      'image',
      'seller_currency',
      'country_code',
      'can_go_live',
    ]);
    this.markSensitive(v.username);
    this.markSensitive(v.display_name);
    return {
      id: this.pseudonym('seller', v.id),
      username: 'vendeur',
      display_name: v.display_name ? 'Vendeur' : null,
      image: v.image ? this.media(v.image) : null,
      seller_currency: prim(v.seller_currency),
      country_code: prim(v.country_code),
      can_go_live: prim(v.can_go_live),
    };
  }

  private buyer(v: unknown): Json {
    if (!isObj(v)) return null;
    this.note('UserSummary', v, ['id', 'username', 'display_name']);
    this.markSensitive(v.username);
    this.markSensitive(v.display_name);
    return {
      id: this.pseudonym('buyer', v.id),
      username: this.pseudonym('acheteuse', `username:${String(v.username)}`),
      display_name: null,
    };
  }

  private discount(v: unknown): Json {
    if (!isObj(v)) return null;
    this.note('Discount', v, ['type', 'amount']);
    return { type: prim(v.type), amount: this.money(v.amount) };
  }

  order(v: unknown): Json {
    if (!isObj(v)) return null;
    this.note('Order', v, [
      'id',
      'url',
      'status',
      'show_id',
      'transaction_type',
      'buyer',
      'amounts',
      'created_at',
      'updated_at',
      'cancelled_at',
    ]);
    const a = isObj(v.amounts) ? v.amounts : {};
    this.note('OrderAmounts', a, ['subtotal', 'shipping', 'tax', 'applied_discount', 'total']);
    return {
      id: this.pseudonym('order', v.id),
      url: this.url(v.url),
      status: prim(v.status),
      show_id: this.pseudonym('show', v.show_id),
      transaction_type: prim(v.transaction_type),
      buyer: this.buyer(v.buyer),
      amounts: {
        subtotal: this.money(a.subtotal),
        shipping: this.money(a.shipping),
        tax: this.money(a.tax),
        applied_discount: this.discount(a.applied_discount),
        total: this.money(a.total),
      },
      created_at: prim(v.created_at),
      updated_at: prim(v.updated_at),
      cancelled_at: prim(v.cancelled_at),
    };
  }

  orderItem(v: unknown): Json {
    if (!isObj(v)) return null;
    this.note('OrderItem', v, [
      'id',
      'order_id',
      'product_id',
      'variant_id',
      'product_external_id',
      'variant_external_id',
      'purchased_item',
      'quantity',
      'unit_price',
      'price_includes_tax',
      'shipment_id',
    ]);
    const p = isObj(v.purchased_item) ? v.purchased_item : null;
    if (p) this.note('PurchasedItem', p, ['title', 'description', 'sku']);
    return {
      id: this.pseudonym('item', v.id),
      order_id: this.pseudonym('order', v.order_id),
      product_id: this.pseudonym('product', v.product_id),
      variant_id: this.pseudonym('variant', v.variant_id),
      product_external_id: this.text(v.product_external_id),
      variant_external_id: this.text(v.variant_external_id),
      purchased_item: p && {
        title: this.text(p.title),
        description: this.freeText(p.description),
        sku: this.text(p.sku),
      },
      quantity: prim(v.quantity),
      unit_price: this.money(v.unit_price),
      price_includes_tax: prim(v.price_includes_tax),
      shipment_id: this.pseudonym('shipment', v.shipment_id),
    };
  }

  show(v: unknown): Json {
    if (!isObj(v)) return null;
    this.note('Show', v, [
      'id',
      'title',
      'url',
      'description',
      'status',
      'visibility',
      'scheduled_start_at',
      'ended_at',
      'thumbnail',
      'created_at',
      'updated_at',
    ]);
    return {
      id: this.pseudonym('show', v.id),
      title: this.showTitle(v.id, v.title),
      url: this.url(v.url),
      description: this.freeText(v.description),
      status: prim(v.status),
      visibility: prim(v.visibility),
      scheduled_start_at: prim(v.scheduled_start_at),
      ended_at: prim(v.ended_at),
      thumbnail: v.thumbnail ? this.media(v.thumbnail) : null,
      created_at: prim(v.created_at),
      updated_at: prim(v.updated_at),
    };
  }

  showAnalytics(v: unknown): Json {
    if (!isObj(v)) return null;
    const moneyFields = [
      'sales',
      'estimated_earnings',
      'average_order_value',
      'giveaway_spend',
    ] as const;
    const numberFields = [
      'orders_count',
      'giveaway_orders_count',
      'show_impression_count',
      'show_clickthrough_rate',
      'buyers_count',
      'first_time_buyers_count',
      'returning_buyers_count',
      'giveaway_winners_count',
      'first_time_giveaway_winners_count',
      'returning_giveaway_winners_count',
      'buyer_shares_count',
      'stream_minutes',
      'max_concurrent_viewers',
      'total_views',
      'distinct_viewers_count',
      'average_rating',
    ] as const;
    this.note('ShowAnalytics', v, [
      'show_id',
      'title',
      'start_time',
      'started_by_username',
      'calculation_status',
      ...moneyFields,
      ...numberFields,
    ]);
    this.markSensitive(v.started_by_username);
    const out: { [key: string]: Json } = {
      show_id: this.pseudonym('show', v.show_id),
      title: this.showTitle(v.show_id, v.title),
      start_time: prim(v.start_time),
      started_by_username: v.started_by_username ? 'vendeur' : null,
      calculation_status: prim(v.calculation_status),
    };
    for (const f of moneyFields) out[f] = this.money(v[f]);
    for (const f of numberFields) out[f] = prim(v[f]);
    return out;
  }

  report(v: unknown): Json {
    if (!isObj(v)) return null;
    this.note('Report', v, [
      'id',
      'report_type',
      'status',
      'report_parameters',
      'report_url',
      'created_at',
      'updated_at',
    ]);
    const params = isObj(v.report_parameters) ? v.report_parameters : null;
    return {
      id: this.pseudonym('report', v.id),
      report_type: prim(v.report_type),
      status: prim(v.status),
      report_parameters:
        params && Object.fromEntries(Object.entries(params).map(([k, x]) => [k, prim(x)])),
      // URL signée : un accès au rapport. Jamais écrite.
      report_url: this.url(v.report_url),
      created_at: prim(v.created_at),
      updated_at: prim(v.updated_at),
    };
  }

  private plainList(type: string, v: unknown, keys: readonly string[]): Json {
    if (!Array.isArray(v)) return [];
    return v.map((x) => {
      if (!isObj(x)) return null;
      this.note(type, x, keys);
      return Object.fromEntries(
        keys.map((k) => [
          k,
          Array.isArray(x[k]) ? (x[k] as unknown[]).map((y) => this.text(y)) : this.text(x[k]),
        ]),
      );
    });
  }

  product(v: unknown): Json {
    if (!isObj(v)) return null;
    this.note('Product', v, [
      'id',
      'title',
      'description',
      'external_id',
      'url',
      'category',
      'attributes',
      'options',
      'media',
      'dimension_profile',
      'hazardous_material',
      'created_at',
      'updated_at',
    ]);
    const category = isObj(v.category) ? v.category : null;
    return {
      id: this.pseudonym('product', v.id),
      title: this.text(v.title),
      description: this.freeText(v.description),
      external_id: this.text(v.external_id),
      url: this.url(v.url),
      category: category && { id: prim(category.id), name: this.text(category.name) },
      attributes: this.plainList('ProductAttribute', v.attributes, ['id', 'name', 'value']),
      options: this.plainList('ProductOption', v.options, ['id', 'name', 'values']),
      media: Array.isArray(v.media) ? v.media.map((m) => this.media(m)) : [],
      dimension_profile: this.dimensionProfile(v.dimension_profile),
      hazardous_material: prim(v.hazardous_material),
      created_at: prim(v.created_at),
      updated_at: prim(v.updated_at),
    };
  }

  private dimensionProfile(v: unknown): Json {
    if (!isObj(v)) return null;
    this.note('DimensionProfile', v, ['id', 'name', 'weight', 'dimensions', 'ownership', 'active']);
    const flat = (x: unknown): Json =>
      isObj(x) ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, prim(y)])) : null;
    return {
      id: prim(v.id),
      name: this.text(v.name),
      weight: flat(v.weight),
      dimensions: flat(v.dimensions),
      ownership: prim(v.ownership),
      active: prim(v.active),
    };
  }

  variant(v: unknown): Json {
    if (!isObj(v)) return null;
    this.note('ProductVariant', v, [
      'id',
      'product_id',
      'sku',
      'external_id',
      'selected_options',
      'price',
      'country_of_origin',
      'inventory',
      'media',
    ]);
    const inventory = isObj(v.inventory) ? v.inventory : null;
    if (inventory) this.note('VariantInventory', inventory, ['available_quantity']);
    return {
      id: this.pseudonym('variant', v.id),
      product_id: this.pseudonym('product', v.product_id),
      sku: this.text(v.sku),
      external_id: this.text(v.external_id),
      selected_options: this.plainList('SelectedOption', v.selected_options, [
        'id',
        'name',
        'value_id',
        'value',
      ]),
      price: this.money(v.price),
      country_of_origin: prim(v.country_of_origin),
      inventory: inventory && { available_quantity: prim(inventory.available_quantity) },
      media: Array.isArray(v.media) ? v.media.map((m) => this.media(m)) : [],
    };
  }

  /** Page `{ data, next_cursor }` : chaque élément passe par `item` ; le curseur devient un pseudonyme. */
  page(v: unknown, item: (x: unknown) => Json): Json {
    if (!isObj(v)) return null;
    this.note('Page', v, ['data', 'next_cursor']);
    return {
      data: Array.isArray(v.data) ? v.data.map(item) : [],
      next_cursor: this.pseudonym('cursor', v.next_cursor),
    };
  }

  /** Corps d'une réponse d'erreur : gardé pour le constat, chaînes nettoyées. */
  error(v: unknown): Json {
    if (Array.isArray(v)) return v.map((x) => this.error(x));
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.error(x)]));
    return this.text(v);
  }

  /** Rapport financier CSV : colonnes connues seulement (docs/02c §3), mêmes séparateur et fins de ligne. */
  financialCsv(text: string): string {
    const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { skipEmptyLines: true });
    const [header = [], ...rows] = parsed.data;
    const columns = header.map((h) => h.trim());
    // Premier passage : les pseudos des acheteuses sont sensibles partout dans le fichier.
    const buyerCol = columns.indexOf('buyer_name');
    for (const r of rows) if (buyerCol >= 0) this.markSensitive(r[buyerCol]);
    const showCol = columns.indexOf('livestream_id');
    const unknown = new Set<string>();
    const out = rows.map((r) =>
      columns.map((c, i) => {
        const cell = r[i] ?? '';
        const rule = CSV_COLUMNS[c];
        if (rule === undefined) {
          unknown.add(c);
          return cell === '' ? '' : '[colonne inconnue]';
        }
        if (cell === '') return '';
        if (rule === 'drop') return '';
        if (rule === 'free') return String(this.freeText(cell));
        if (rule === 'title') {
          if (!this.options.hideShowTitles) return this.scrub(cell);
          return String(this.showTitle(showCol >= 0 ? r[showCol] : null, cell));
        }
        if (rule === 'keep') return this.scrub(cell, false);
        if (rule === 'text') return this.scrub(cell);
        return this.pseudonym(rule.id, cell) ?? '';
      }),
    );
    if (unknown.size) this.unknownFields.set('FinancialReportCsv', unknown);
    return Papa.unparse([header, ...out], {
      delimiter: parsed.meta.delimiter,
      newline: parsed.meta.linebreak,
    });
  }
}

/**
 * `keep` : valeur structurée (date, montant, code) gardée ; `text` : texte lisible, nettoyé ; `free` : texte
 * libre retiré ; `drop` : jamais conservé ; `title` : titre de live ; `{ id }` : pseudonyme.
 */
type CsvRule = 'keep' | 'text' | 'drop' | 'free' | 'title' | { id: string };

/** Colonnes du rapport financier, dans l'ordre de docs/02c §3. */
export const CSV_COLUMNS: Readonly<Record<string, CsvRule>> = {
  transaction_completed_at_utc: 'keep',
  order_placed_at_utc: 'keep',
  seller_id: { id: 'seller' },
  transaction_type: 'keep',
  transaction_message: 'text',
  order_id: { id: 'order' },
  listing_title: 'text',
  listing_description: 'free',
  product_category: 'keep',
  buy_format: 'keep',
  sale_type: 'keep',
  quantity_sold: 'keep',
  sku: 'keep',
  cost_of_goods: 'keep',
  livestream_id: { id: 'show' },
  livestream_title: 'title',
  // Pseudo de l'acheteuse : jamais conservé (docs/02c §3).
  buyer_name: 'drop',
  buyer_state: 'keep',
  buyer_country: 'keep',
  shipment_id: { id: 'shipment' },
  transaction_currency: 'keep',
  transaction_amount: 'keep',
  buyer_paid: 'keep',
  original_item_price: 'keep',
  coupon_cost: 'keep',
  post_coupon_price: 'keep',
  seller_shipping_charge: 'keep',
  commission_fee: 'keep',
  commission_tax: 'keep',
  processing_fee: 'keep',
  processing_fee_tax: 'keep',
  ledger_transaction_id: { id: 'ledger' },
};

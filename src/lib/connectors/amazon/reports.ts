/**
 * Amazon without API access: sellers download standard reports from Seller Central
 * and the Ads console (CSV, TSV or XLSX converted to CSV on upload) and this adapter
 * turns them into the same Dataset the API connector produces.
 *
 * Sales come from the All Orders report when present (exact per SKU per day),
 * otherwise from Business Reports "Sales and Traffic by Date" split across SKUs by
 * their share in "Detail Page Sales and Traffic by Child Item".
 */
import { addDays, eachDay, today } from "../../dates";
import type { AdDaily, Campaign, DateRange, Keyword, MatchType, Product, ProposedAction, SalesDaily } from "../../types";
import { localDate, parseFlexibleDate, parseRecords, pick, toNumber } from "../csv";
import type { ReportFile, ReportSource } from "../report-source";
import { isScpHeader, isSqpHeader, stripPreamble } from "./brand-analytics";
import { simulated, type MarketplaceConnector } from "../types";

export const AMAZON_REPORT_KINDS = {
  amazon_orders: "All Orders report",
  amazon_business_date: "Business Report: Sales and Traffic by Date",
  amazon_business_asin: "Business Report: Detail Page Sales and Traffic by Child Item",
  amazon_ads_search_terms: "Sponsored Products: Search term report",
  amazon_ads_products: "Sponsored Products: Advertised product report",
  amazon_ads_campaigns: "Sponsored Products: Campaign report",
  amazon_listings: "Active / All Listings report",
  amazon_fba_inventory: "Manage FBA Inventory report",
  amazon_sqp: "Brand Analytics: Search Query Performance",
  amazon_scp: "Brand Analytics: Search Catalog Performance",
} as const;
export type AmazonReportKind = keyof typeof AMAZON_REPORT_KINDS;

/** Figures out which Amazon report a file is from its header row. */
export function detectAmazonReport(raw: string): AmazonReportKind | null {
  const content = stripPreamble(raw).content;
  const first = parseRecords(content.split(/\r?\n/, 2).join("\n") + "\n")[0];
  const keys = new Set(Object.keys(first ?? {}));
  if (!keys.size) {
    // header-only file
    const recs = parseRecords(`${content.split(/\r?\n/, 1)[0]}\n_`);
    for (const k of Object.keys(recs[0] ?? {})) keys.add(k);
  }
  const has = (...k: string[]) => k.some((x) => keys.has(x));
  if (isSqpHeader(keys)) return "amazon_sqp";
  if (isScpHeader(keys)) return "amazon_scp";
  if (has("amazon order id") && has("purchase date")) return "amazon_orders";
  if (has("customer search term")) return "amazon_ads_search_terms";
  if (has("advertised sku", "advertised asin")) return "amazon_ads_products";
  if (has("afn fulfillable quantity")) return "amazon_fba_inventory";
  if (has("seller sku") && has("item name")) return "amazon_listings";
  if (has("child asin") && has("ordered product sales", "units ordered")) return "amazon_business_asin";
  if (has("date") && has("ordered product sales")) return "amazon_business_date";
  if (has("campaign name") && has("spend", "cost", "impressions")) return "amazon_ads_campaigns";
  return null;
}

export interface ReportMeta {
  /** Period a totals-only report covers (Business Report by Child Item, Brand Analytics) */
  from?: string;
  to?: string;
  /** Brand Analytics: Brand: X or ASIN: Y */
  scope?: string;
}

// ---------- parsing helpers ----------

/** Picks day-first or month-first for a whole column of numeric dates (amazon.in exports are usually day-first). */
function columnDateParser(values: (string | undefined)[]): (v: string | undefined) => string | null {
  let monthFirst = false;
  for (const v of values) {
    const m = v?.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
    if (!m) continue;
    if (+m[1] > 12) {
      monthFirst = false;
      break;
    }
    if (+m[2] > 12) {
      monthFirst = true;
      break;
    }
  }
  return (v) => {
    if (!v) return null;
    const s = v.trim();
    const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/);
    if (m) {
      const [a, b] = monthFirst ? [+m[2], +m[1]] : [+m[1], +m[2]];
      const y = m[3].length === 2 ? `20${m[3]}` : m[3];
      return `${y}-${String(b).padStart(2, "0")}-${String(a).padStart(2, "0")}`;
    }
    return parseFlexibleDate(s);
  };
}

/** "95.5%" -> 0.955; 0.955 (XLSX) -> 0.955 */
function share(v: string | undefined): number | null {
  if (v == null || v === "") return null;
  const n = toNumber(v);
  return v.includes("%") || n > 1 ? n / 100 : n;
}

/** Splits an integer total across weights so the parts are integers that add up to the total (largest remainder). */
export function apportion(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const t = Math.round(total);
  if (!sum || !t) return weights.map(() => 0);
  const exact = weights.map((w) => (t * w) / sum);
  const out = exact.map(Math.floor);
  let left = t - out.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => [e - Math.floor(e), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k][1]]++;
  return out;
}

/** Splits a money amount into parts that add up to the paisa. */
export const apportionMoney = (total: number, weights: number[]) => apportion(Math.round(total * 100), weights).map((p) => p / 100);

const MONEY = (r: Record<string, string>, aliases: string[]) => toNumber(pick(r, aliases));

const AD = {
  date: ["date", "start date"],
  end: ["end date"],
  campaign: ["campaign name", "campaign"],
  adGroup: ["ad group name", "ad group"],
  targeting: ["targeting", "keyword", "keyword text"],
  match: ["match type"],
  term: ["customer search term", "search term"],
  impressions: ["impressions"],
  clicks: ["clicks"],
  spend: ["spend", "cost"],
  sales: ["7 day total sales*", "14 day total sales*", "total sales*", "sales*"],
  orders: ["7 day total orders*", "14 day total orders*", "total orders*", "orders*", "purchases*"],
  sku: ["advertised sku", "sku"],
  asin: ["advertised asin", "asin"],
  status: ["campaign status", "status", "state"],
  budget: ["budget", "campaign budget amount", "daily budget"],
  type: ["campaign type", "ad type"],
};

const slug = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const campaignIdOf = (name: string) => `cmp:${slug(name)}`;

function matchTypeOf(match: string | undefined, targeting: string | undefined): MatchType {
  const m = (match ?? "").toLowerCase();
  if (m.includes("exact")) return "exact";
  if (m.includes("phrase")) return "phrase";
  if (m.includes("broad")) return "broad";
  // Auto targeting rows show "*" or groups like close-match / loose-match / substitutes / complements.
  if (/^(\*|close-match|loose-match|substitutes|complements)$/i.test((targeting ?? "").trim()) || m === "-" || m === "") return "auto";
  return "broad";
}

/** Rows of summary-style ad reports (Start Date..End Date) are spread evenly over their days. */
function rowDays(r: Record<string, string>, parseDate: (v: string | undefined) => string | null): string[] {
  const from = parseDate(pick(r, AD.date));
  if (!from) return [];
  const to = parseDate(pick(r, AD.end));
  if (!to || to <= from) return [from];
  return eachDay({ from, to });
}

interface AdRow {
  date: string;
  campaign: string;
  adGroup: string;
  targeting: string;
  match: MatchType;
  term: string;
  sku: string;
  impressions: number;
  clicks: number;
  spend: number;
  sales: number;
  orders: number;
}

export function parseAdReport(content: string): AdRow[] {
  const recs = parseRecords(content);
  const parseDate = columnDateParser(recs.map((r) => pick(r, AD.date)));
  const out: AdRow[] = [];
  for (const r of recs) {
    const campaign = pick(r, AD.campaign);
    if (!campaign) continue;
    const days = rowDays(r, parseDate);
    if (!days.length) continue;
    const even = days.map(() => 1);
    const targeting = pick(r, AD.targeting) ?? "";
    const base = {
      campaign,
      adGroup: pick(r, AD.adGroup) ?? "",
      targeting,
      match: matchTypeOf(pick(r, AD.match), targeting),
      term: pick(r, AD.term) ?? "",
      sku: pick(r, AD.sku) ?? "",
    };
    const spend = apportionMoney(MONEY(r, AD.spend), even);
    const sales = apportionMoney(MONEY(r, AD.sales), even);
    const impressions = apportion(toNumber(pick(r, AD.impressions)), even);
    const clicks = apportion(toNumber(pick(r, AD.clicks)), even);
    const orders = apportion(toNumber(pick(r, AD.orders)), even);
    days.forEach((date, i) => out.push({ date, ...base, spend: spend[i], sales: sales[i], impressions: impressions[i], clicks: clicks[i], orders: orders[i] }));
  }
  return out;
}

export interface BusinessDay {
  date: string;
  sales: number;
  units: number;
  orders: number;
  sessions: number;
  refunds: number;
}

export function parseBusinessByDate(content: string): BusinessDay[] {
  const recs = parseRecords(content);
  const parseDate = columnDateParser(recs.map((r) => pick(r, ["date"])));
  const out: BusinessDay[] = [];
  for (const r of recs) {
    const date = parseDate(pick(r, ["date"]));
    if (!date) continue;
    out.push({
      date,
      sales: MONEY(r, ["ordered product sales"]),
      units: toNumber(pick(r, ["units ordered"])),
      orders: toNumber(pick(r, ["total order items"])),
      sessions: toNumber(pick(r, ["sessions total", "sessions"])),
      refunds: toNumber(pick(r, ["units refunded"])),
    });
  }
  return out;
}

export interface BusinessAsin {
  sku: string;
  asin: string;
  title: string;
  sales: number;
  units: number;
  orders: number;
  sessions: number;
  buyBoxPct: number | null;
}

export function parseBusinessByAsin(content: string): BusinessAsin[] {
  return parseRecords(content)
    .map((r) => ({
      sku: pick(r, ["sku"]) ?? "",
      asin: pick(r, ["child asin", "asin"]) ?? "",
      title: pick(r, ["title"]) ?? "",
      sales: MONEY(r, ["ordered product sales"]),
      units: toNumber(pick(r, ["units ordered"])),
      orders: toNumber(pick(r, ["total order items"])),
      sessions: toNumber(pick(r, ["sessions total", "sessions"])),
      buyBoxPct: share(pick(r, ["featured offer buy box percentage", "buy box percentage", "featured offer percentage"])),
    }))
    .filter((r) => r.sku || r.asin);
}

interface OrderLine {
  key: string;
  date: string;
  sku: string;
  asin: string;
  title: string;
  orderId: string;
  units: number;
  revenue: number;
  pending: boolean;
}

export function parseOrderReport(content: string, utcOffsetMinutes = 330): OrderLine[] {
  const out: OrderLine[] = [];
  for (const r of parseRecords(content)) {
    const status = (pick(r, ["order status"]) ?? "").toLowerCase();
    const itemStatus = (pick(r, ["item status"]) ?? "").toLowerCase();
    if (status === "cancelled" || itemStatus === "cancelled") continue;
    const sku = pick(r, ["sku"]);
    const purchased = pick(r, ["purchase date"]);
    if (!sku || !purchased) continue;
    const orderId = pick(r, ["amazon order id"]) ?? "";
    const priceRaw = pick(r, ["item price"]);
    out.push({
      key: `${orderId}|${sku}`,
      date: localDate(purchased, utcOffsetMinutes),
      sku,
      asin: pick(r, ["asin"]) ?? "",
      title: pick(r, ["product name"]) ?? "",
      orderId,
      units: toNumber(pick(r, ["quantity", "quantity purchased"])),
      revenue: toNumber(priceRaw),
      pending: !priceRaw,
    });
  }
  return out;
}

interface InventoryRow {
  sku: string;
  asin: string;
  title: string;
  price: number;
  stock: number;
  inbound: number;
}

export function parseListingsReport(content: string): InventoryRow[] {
  return parseRecords(content)
    .filter((r) => (pick(r, ["status"]) ?? "Active").toLowerCase() !== "inactive" || toNumber(pick(r, ["quantity"])) > 0)
    .map((r) => ({
      sku: pick(r, ["seller sku", "sku"]) ?? "",
      asin: pick(r, ["asin1", "asin"]) ?? "",
      title: pick(r, ["item name", "product name"]) ?? "",
      price: toNumber(pick(r, ["price"])),
      stock: toNumber(pick(r, ["quantity"])),
      inbound: 0,
    }))
    .filter((r) => r.sku);
}

export function parseFbaInventory(content: string): InventoryRow[] {
  return parseRecords(content)
    .map((r) => ({
      sku: pick(r, ["sku", "seller sku"]) ?? "",
      asin: pick(r, ["asin"]) ?? "",
      title: pick(r, ["product name"]) ?? "",
      price: toNumber(pick(r, ["your price"])),
      stock: toNumber(pick(r, ["afn fulfillable quantity"])) + toNumber(pick(r, ["mfn fulfillable quantity"])),
      inbound: toNumber(pick(r, ["afn inbound working quantity"])) + toNumber(pick(r, ["afn inbound shipped quantity"])) + toNumber(pick(r, ["afn inbound receiving quantity"])),
    }))
    .filter((r) => r.sku);
}

// ---------- connector ----------

export interface AmazonReportsOptions {
  referralFeePct?: number;
  fulfilmentFee?: number;
  /** Period for files that need one (Business Report by Child Item), by file name */
  meta?: Map<string, ReportMeta>;
}

export class AmazonReportsConnector implements MarketplaceConnector {
  id = "amazon" as const;
  name = "Amazon";
  currency = "INR" as const;
  capabilities = { sales: true, inventory: true, ads: true, adWrites: false, buyBox: true };

  constructor(
    private reports: ReportSource & { listWithMeta?(kind: string): Promise<(ReportFile & { meta?: ReportMeta })[]> },
    private opts: AmazonReportsOptions = {},
  ) {}

  mode() {
    return "live" as const;
  }

  private memo = new Map<string, Promise<unknown>>();
  private once<T>(key: string, fn: () => Promise<T>): Promise<T> {
    if (!this.memo.has(key)) this.memo.set(key, fn());
    return this.memo.get(key) as Promise<T>;
  }
  private files(kind: AmazonReportKind) {
    return this.once(`files:${kind}`, async () => (this.reports.listWithMeta ? this.reports.listWithMeta(kind) : this.reports.list(kind)) as Promise<(ReportFile & { meta?: ReportMeta })[]>);
  }

  /** Later uploads win for overlapping order lines. */
  private orders() {
    return this.once("orders", async () => {
      const by = new Map<string, OrderLine>();
      for (const f of await this.files("amazon_orders")) for (const o of parseOrderReport(f.content)) by.set(o.key, o);
      return Array.from(by.values());
    });
  }
  private byDate() {
    return this.once("byDate", async () => {
      const by = new Map<string, BusinessDay>();
      for (const f of await this.files("amazon_business_date")) for (const d of parseBusinessByDate(f.content)) by.set(d.date, d);
      return by;
    });
  }
  /** Latest by-child-item file, plus its period if one was given. */
  private byAsin() {
    return this.once("byAsin", async () => {
      const files = await this.files("amazon_business_asin");
      const f = files[files.length - 1];
      return f ? { rows: parseBusinessByAsin(f.content), meta: f.meta ?? {} } : null;
    });
  }
  private inventory() {
    return this.once("inventory", async () => {
      const by = new Map<string, InventoryRow>();
      for (const f of await this.files("amazon_listings")) for (const r of parseListingsReport(f.content)) by.set(r.sku, r);
      for (const f of await this.files("amazon_fba_inventory"))
        for (const r of parseFbaInventory(f.content)) {
          const prev = by.get(r.sku);
          by.set(r.sku, prev ? { ...prev, stock: prev.stock + r.stock, inbound: r.inbound, price: prev.price || r.price, title: prev.title || r.title } : r);
        }
      return by;
    });
  }
  private adRows(kind: "amazon_ads_search_terms" | "amazon_ads_products" | "amazon_ads_campaigns") {
    return this.once(`ads:${kind}`, async () => {
      // Overlapping exports: the latest file wins for each day it covers.
      const byDay = new Map<string, AdRow[]>();
      for (const f of await this.files(kind)) {
        const rows = parseAdReport(f.content);
        const days = new Set(rows.map((r) => r.date));
        for (const d of days) byDay.set(d, []);
        for (const r of rows) byDay.get(r.date)!.push(r);
      }
      return Array.from(byDay.values()).flat();
    });
  }

  /** SKU for each ASIN, from every report that has both. */
  private async asinToSku() {
    const map = new Map<string, string>();
    for (const r of (await this.byAsin())?.rows ?? []) if (r.asin && r.sku) map.set(r.asin, r.sku);
    for (const r of (await this.inventory()).values()) if (r.asin) map.set(r.asin, r.sku);
    for (const o of await this.orders()) if (o.asin) map.set(o.asin, o.sku);
    return map;
  }

  /** Per-SKU share of sales and sessions from the by-child-item report. */
  private async skuShares() {
    const asin = await this.byAsin();
    if (!asin) return null;
    const a2s = await this.asinToSku();
    const by = new Map<string, BusinessAsin>();
    for (const r of asin.rows) {
      const sku = r.sku || a2s.get(r.asin) || r.asin;
      const prev = by.get(sku);
      by.set(sku, prev ? { ...prev, sales: prev.sales + r.sales, units: prev.units + r.units, orders: prev.orders + r.orders, sessions: prev.sessions + r.sessions } : { ...r, sku });
    }
    const total = { sales: 0, units: 0, orders: 0, sessions: 0 };
    for (const r of by.values()) {
      total.sales += r.sales;
      total.units += r.units;
      total.orders += r.orders;
      total.sessions += r.sessions;
    }
    return { by, total, meta: asin.meta };
  }

  async getSales(range: DateRange): Promise<SalesDaily[]> {
    const orders = await this.orders();
    const days = await this.byDate();
    const shares = await this.skuShares();
    const out = new Map<string, SalesDaily>();
    const add = (date: string, sku: string, d: Partial<SalesDaily>) => {
      if (date < range.from || date > range.to) return;
      const key = `${date}|${sku}`;
      const cur = out.get(key) ?? { date, marketplace: "amazon" as const, sku, orders: 0, units: 0, revenue: 0, returns: 0, sessions: 0 };
      cur.orders += d.orders ?? 0;
      cur.units += d.units ?? 0;
      cur.revenue += d.revenue ?? 0;
      cur.returns += d.returns ?? 0;
      cur.sessions += d.sessions ?? 0;
      out.set(key, cur);
    };
    const skus = shares && shares.total.sales + shares.total.sessions ? Array.from(shares.by.values()) : [];
    /** Splits one day's totals across SKUs; integer fields are apportioned so they still add up. */
    const split = (date: string, d: { revenue?: number; units?: number; orders?: number; returns?: number; sessions?: number }) => {
      if (!skus.length) return add(date, "ALL", d);
      const bySales = skus.map((r) => (shares!.total.sales ? r.sales : r.sessions));
      const bySessions = skus.map((r) => (shares!.total.sessions ? r.sessions : r.sales));
      const ints = {
        units: apportion(d.units ?? 0, bySales),
        orders: apportion(d.orders ?? 0, bySales),
        returns: apportion(d.returns ?? 0, bySales),
        sessions: apportion(d.sessions ?? 0, bySessions),
      };
      const revenue = apportionMoney(d.revenue ?? 0, bySales);
      skus.forEach((r, i) => {
        const part = { revenue: revenue[i], units: ints.units[i], orders: ints.orders[i], returns: ints.returns[i], sessions: ints.sessions[i] };
        if (part.revenue || part.units || part.orders || part.returns || part.sessions) add(date, r.sku, part);
      });
    };

    if (orders.length) {
      const inv = await this.inventory();
      const avgPrice = new Map<string, number>();
      for (const r of shares?.by.values() ?? []) if (r.units) avgPrice.set(r.sku, r.sales / r.units);
      const perOrder = new Map<string, Set<string>>();
      for (const o of orders) {
        const price = o.pending ? o.units * (inv.get(o.sku)?.price || avgPrice.get(o.sku) || 0) : o.revenue;
        const k = `${o.date}|${o.sku}`;
        const seen = perOrder.get(k) ?? new Set();
        const newOrder = !seen.has(o.orderId);
        seen.add(o.orderId);
        perOrder.set(k, seen);
        add(o.date, o.sku, { orders: newOrder ? 1 : 0, units: o.units, revenue: price });
      }
      // Sessions and refunds only exist at day level.
      for (const d of days.values()) split(d.date, { sessions: d.sessions, returns: d.refunds });
    } else if (days.size) {
      for (const d of days.values()) split(d.date, { revenue: d.sales, units: d.units, orders: d.orders, sessions: d.sessions, returns: d.refunds });
    } else if (shares) {
      const { from, to } = shares.meta;
      if (!from || !to) throw new Error('The "Detail Page Sales and Traffic by Child Item" report has no dates. Upload it again with its date range, or add the "Sales and Traffic by Date" or All Orders report.');
      const period = eachDay({ from, to });
      const even = period.map(() => 1);
      for (const r of shares.by.values()) {
        const u = apportion(r.units, even);
        const o = apportion(r.orders, even);
        const se = apportion(r.sessions, even);
        const rev = apportionMoney(r.sales, even);
        period.forEach((date, i) => add(date, r.sku, { revenue: rev[i], units: u[i], orders: o[i], sessions: se[i] }));
      }
    }
    return Array.from(out.values()).map((s) => ({ ...s, revenue: Math.round(s.revenue * 100) / 100 }));
  }

  async getProducts(): Promise<Product[]> {
    const inv = await this.inventory();
    const shares = await this.skuShares();
    const orders = await this.orders();
    const end = addDays(today(), -1);
    const info = new Map<string, { asin: string; title: string; price: number; units: number; revenue: number }>();
    const touch = (sku: string) => {
      let i = info.get(sku);
      if (!i) info.set(sku, (i = { asin: "", title: "", price: 0, units: 0, revenue: 0 }));
      return i;
    };
    for (const r of inv.values()) Object.assign(touch(r.sku), { asin: r.asin, title: r.title, price: r.price });
    for (const r of shares?.by.values() ?? []) {
      const i = touch(r.sku);
      i.asin ||= r.asin;
      i.title ||= r.title;
      if (!i.price && r.units) i.price = Math.round((r.sales / r.units) * 100) / 100;
    }
    for (const o of orders) {
      const i = touch(o.sku);
      i.asin ||= o.asin;
      i.title ||= o.title;
      if (!o.pending && o.date >= addDays(end, -89)) {
        i.units += o.units;
        i.revenue += o.revenue;
      }
    }
    for (const r of await this.adRows("amazon_ads_products")) if (r.sku) touch(r.sku);
    if (!info.size && (await this.byDate()).size) touch("ALL").title = "All products (add the Child Item report to split by product)";

    return Array.from(info.entries()).map(([sku, i]) => ({
      marketplace: "amazon" as const,
      sku,
      listingId: i.asin || sku,
      title: i.title || sku,
      category: "",
      price: i.price || (i.units ? Math.round((i.revenue / i.units) * 100) / 100 : 0),
      cogs: 0,
      referralFeePct: this.opts.referralFeePct ?? 0.15,
      fulfilmentFee: this.opts.fulfilmentFee ?? 70,
      stock: inv.get(sku)?.stock ?? 0,
      inboundStock: inv.get(sku)?.inbound ?? 0,
      buyBoxPct: shares?.by.get(sku)?.buyBoxPct ?? null,
      rank: null,
    }));
  }

  /** Ad rows from the most detailed ads report uploaded. */
  private async bestAdRows() {
    const terms = await this.adRows("amazon_ads_search_terms");
    if (terms.length) return { rows: terms, level: "search_term" as const };
    const prods = await this.adRows("amazon_ads_products");
    if (prods.length) return { rows: prods, level: "product" as const };
    return { rows: await this.adRows("amazon_ads_campaigns"), level: "campaign" as const };
  }

  /** Ad group -> advertised SKU (the one with most spend), from the advertised product report. */
  private async adGroupSkus() {
    const spend = new Map<string, Map<string, number>>();
    for (const r of await this.adRows("amazon_ads_products")) {
      if (!r.sku) continue;
      const k = `${slug(r.campaign)}|${slug(r.adGroup)}`;
      const m = spend.get(k) ?? new Map();
      m.set(r.sku, (m.get(r.sku) ?? 0) + r.spend + 0.001);
      spend.set(k, m);
    }
    const out = new Map<string, string>();
    for (const [k, m] of spend) out.set(k, Array.from(m.entries()).sort((a, b) => b[1] - a[1])[0][0]);
    return out;
  }

  private keywordIdOf(r: AdRow) {
    const group = `${slug(r.campaign)}|${slug(r.adGroup)}`;
    return r.match === "auto" ? `adgroup:${group}` : `kw:${group}|${slug(r.targeting)}|${r.match}`;
  }

  async getCampaigns(): Promise<{ campaigns: Campaign[]; keywords: Keyword[] }> {
    const meta = new Map<string, { status?: string; budget?: number; type?: string }>();
    for (const f of await this.files("amazon_ads_campaigns"))
      for (const r of parseRecords(f.content)) {
        const name = pick(r, AD.campaign);
        if (!name) continue;
        meta.set(campaignIdOf(name), { status: pick(r, AD.status), budget: toNumber(pick(r, AD.budget)) || undefined, type: pick(r, AD.type) });
      }
    const { rows } = await this.bestAdRows();
    const campaignRows = await this.adRows("amazon_ads_campaigns");
    const groupSku = await this.adGroupSkus();
    const campaigns = new Map<string, Campaign>();
    const keywords = new Map<string, Keyword>();
    for (const r of [...rows, ...campaignRows]) {
      const id = campaignIdOf(r.campaign);
      if (!campaigns.has(id)) {
        const m = meta.get(id) ?? {};
        const type = (m.type ?? "").toLowerCase();
        campaigns.set(id, {
          id,
          marketplace: "amazon",
          name: r.campaign,
          type: type.includes("brand") ? "Sponsored Brands" : type.includes("display") ? "Sponsored Display" : "Sponsored Products",
          state: /paus|archiv|ended|disabled/i.test(m.status ?? "") ? "paused" : "enabled",
          dailyBudget: m.budget ?? 0,
          targetAcos: 0.3,
          skus: [],
        });
      }
      const c = campaigns.get(id)!;
      const sku = r.sku || groupSku.get(`${slug(r.campaign)}|${slug(r.adGroup)}`);
      if (sku && !c.skus.includes(sku)) c.skus.push(sku);
      if (r.adGroup || r.targeting) {
        const kid = this.keywordIdOf(r);
        if (!keywords.has(kid))
          keywords.set(kid, { id: kid, marketplace: "amazon", campaignId: id, adGroupId: slug(r.adGroup), text: r.match === "auto" ? "(auto targeting)" : r.targeting, matchType: r.match, bid: 0, state: "enabled" });
      }
    }
    return { campaigns: Array.from(campaigns.values()), keywords: Array.from(keywords.values()) };
  }

  async getAdPerformance(range: DateRange): Promise<AdDaily[]> {
    const { rows, level } = await this.bestAdRows();
    const groupSku = await this.adGroupSkus();
    return rows
      .filter((r) => r.date >= range.from && r.date <= range.to)
      .map((r) => ({
        date: r.date,
        marketplace: "amazon" as const,
        campaignId: campaignIdOf(r.campaign),
        keywordId: level === "search_term" ? this.keywordIdOf(r) : "",
        searchTerm: level === "search_term" ? r.term : "",
        sku: r.sku || groupSku.get(`${slug(r.campaign)}|${slug(r.adGroup)}`) || "",
        impressions: Math.round(r.impressions),
        clicks: Math.round(r.clicks),
        spend: Math.round(r.spend * 100) / 100,
        adSales: Math.round(r.sales * 100) / 100,
        adOrders: Math.round(r.orders),
      }));
  }

  async applyActions(actions: ProposedAction[]) {
    return simulated(actions, "Connected through report uploads: make this change in the Amazon Ads console");
  }
}

/**
 * Retail Report builders: store-level sales KPIs, per-product explorer rows,
 * inventory planning, and Brand Analytics (SQP / SCP) funnels. Pure functions.
 */
import type { ScpRow, SqpRow } from "./connectors/amazon/brand-analytics";
import { computeKpis, productRows, ratio, type Kpis } from "./kpi";
import { periodStart, type Granularity } from "./reports";
import { addDays, eachDay } from "./dates";
import type { Dataset, MarketplaceId, Product, SalesDaily } from "./types";

const matches = (q: string, ...fields: (string | undefined)[]) => !q || fields.some((f) => f?.toLowerCase().includes(q.toLowerCase()));
export const productKey = (p: { marketplace: MarketplaceId; sku: string }) => `${p.marketplace}|${p.sku}`;

// ---------- retail overview ----------

export const RETAIL_METRICS = {
  revenue: { label: "Sales", kind: "money", goodWhen: "up" },
  units: { label: "Units", kind: "count", goodWhen: "up" },
  orders: { label: "Orders", kind: "count", goodWhen: "up" },
  sessions: { label: "Sessions", kind: "count", goodWhen: "up" },
  sessionCvr: { label: "Conversion (orders / sessions)", kind: "pct", goodWhen: "up" },
  aov: { label: "Average order value", kind: "money", goodWhen: "up" },
  organicSales: { label: "Organic sales", kind: "money", goodWhen: "up" },
  tacos: { label: "TACoS", kind: "pct", goodWhen: "down" },
  returnRate: { label: "Return rate", kind: "pct", goodWhen: "down" },
  netProfit: { label: "Net profit", kind: "money", goodWhen: "up" },
} as const;
export type RetailMetric = keyof typeof RETAIL_METRICS;
export const isRetailMetric = (v: unknown): v is RetailMetric => typeof v === "string" && v in RETAIL_METRICS;

/** Retail KPIs per day/week/month across the range (every period present). */
export function retailTrend(d: Dataset, g: Granularity) {
  const periods = new Map<string, { sales: SalesDaily[]; ads: Dataset["ads"] }>();
  for (const day of eachDay(d.range)) if (!periods.has(periodStart(day, g))) periods.set(periodStart(day, g), { sales: [], ads: [] });
  for (const s of d.sales) periods.get(periodStart(s.date, g))?.sales.push(s);
  for (const a of d.ads) periods.get(periodStart(a.date, g))?.ads.push(a);
  return Array.from(periods, ([period, x]) => ({ period, ...computeKpis({ sales: x.sales, ads: x.ads, products: d.products }) })).sort((a, b) => a.period.localeCompare(b.period));
}

// ---------- product explorer ----------

export interface ExplorerRow {
  key: string;
  product: Product;
  k: Kpis;
  prev: Kpis | null;
  daysOfCover: number | null;
}

export function explorerRows(cur: Dataset, prev: Dataset | null, q = ""): ExplorerRow[] {
  const prevBy = new Map(prev ? productRows(prev).map((r) => [productKey(r.product), r.kpis]) : []);
  return productRows(cur)
    .filter(({ product: p }) => matches(q, p.title, p.sku, p.listingId, p.category))
    .map((r) => ({ key: productKey(r.product), product: r.product, k: r.kpis, prev: prevBy.get(productKey(r.product)) ?? null, daysOfCover: r.daysOfCover }))
    .sort((a, b) => b.k.revenue - a.k.revenue);
}

/** Biggest sales gains and drops against the previous period. */
export function movers(rows: ExplorerRow[], n = 5) {
  const withChange = rows.map((r) => ({ ...r, change: r.k.revenue - (r.prev?.revenue ?? 0) })).filter((r) => r.change !== 0);
  return {
    up: withChange.filter((r) => r.change > 0).sort((a, b) => b.change - a.change).slice(0, n),
    down: withChange.filter((r) => r.change < 0).sort((a, b) => a.change - b.change).slice(0, n),
  };
}

// ---------- inventory planning ----------

export type StockStatus = "out" | "critical" | "reorder" | "healthy" | "overstock" | "no-sales";
export const STOCK_LABEL: Record<StockStatus, string> = {
  out: "Out of stock",
  critical: "Stock-out within a week",
  reorder: "Reorder now",
  healthy: "Healthy",
  overstock: "Overstocked",
  "no-sales": "No sales in period",
};
export const STOCK_TONE: Record<StockStatus, "critical" | "serious" | "warning" | "good" | "neutral"> = {
  out: "critical",
  critical: "critical",
  reorder: "serious",
  healthy: "good",
  overstock: "warning",
  "no-sales": "neutral",
};

export interface InventoryRow {
  key: string;
  product: Product;
  avgDailyUnits: number;
  /** on hand + inbound, in days of sales */
  daysOfCover: number | null;
  stockOutDate: string | null;
  reorderQty: number;
  stockValue: number;
  /** sales lost per day while out of stock, at the current rate */
  revenueAtRisk: number;
  status: StockStatus;
}

/**
 * Days of cover counts inbound units too. Reorder quantity brings cover up to
 * leadTime + target days; overstock is more than 3× the target.
 */
export function inventoryPlan(d: Dataset, opts: { leadTimeDays?: number; targetDays?: number; asOf?: string } = {}, q = ""): InventoryRow[] {
  const lead = opts.leadTimeDays ?? 14;
  const target = opts.targetDays ?? 30;
  const asOf = opts.asOf ?? d.range.to;
  return productRows(d)
    .filter(({ product: p }) => matches(q, p.title, p.sku, p.listingId))
    .map(({ product: p, avgDailyUnits }) => {
      const onHand = p.stock + p.inboundStock;
      const daysOfCover = avgDailyUnits > 0 ? onHand / avgDailyUnits : null;
      const status: StockStatus =
        p.stock <= 0 && avgDailyUnits > 0 ? "out" : daysOfCover == null ? "no-sales" : daysOfCover < 7 ? "critical" : daysOfCover < lead + 7 ? "reorder" : daysOfCover > 3 * (lead + target) ? "overstock" : "healthy";
      return {
        key: productKey(p),
        product: p,
        avgDailyUnits,
        daysOfCover,
        stockOutDate: daysOfCover == null ? null : addDays(asOf, Math.floor(daysOfCover)),
        reorderQty: Math.max(0, Math.ceil(avgDailyUnits * (lead + target) - onHand)),
        stockValue: onHand * (p.cogs || 0),
        revenueAtRisk: status === "out" || status === "critical" ? avgDailyUnits * p.price : 0,
        status,
      };
    })
    .sort((a, b) => (a.daysOfCover ?? Infinity) - (b.daysOfCover ?? Infinity));
}

// ---------- Brand Analytics: Search Query Performance ----------

export type SqpSignal = "Visibility gap" | "Click gap" | "Conversion gap" | "Winning";
export const SQP_SIGNAL_HELP: Record<SqpSignal, string> = {
  "Visibility gap": "Big query where you rarely appear. Target it with ads or add it to your title and backend keywords.",
  "Click gap": "Shoppers see you but click competitors. Check main image, price, rating and title.",
  "Conversion gap": "Shoppers click you but buy elsewhere. Check price, reviews, images, A+ content and delivery speed.",
  Winning: "You convert better than your visibility. Scale it with more ad budget.",
};

const share = (s: { total: number; brand: number }) => ratio(s.brand, s.total);

export function sqpReport(rows: SqpRow[], prevRows: SqpRow[] | null, q = "") {
  const prev = new Map((prevRows ?? []).map((r) => [r.query.toLowerCase(), r]));
  const volumes = rows.map((r) => r.volume).sort((a, b) => b - a);
  const bigQuery = volumes[Math.floor(volumes.length / 4)] ?? 0; // top quartile by volume
  return rows
    .filter((r) => matches(q, r.query))
    .map((r) => {
      const imp = share(r.impressions);
      const clk = share(r.clicks);
      const cart = share(r.cartAdds);
      const buy = share(r.purchases);
      const p = prev.get(r.query.toLowerCase());
      let signal: SqpSignal | null = null;
      if (buy != null && clk != null && buy > clk * 1.2 && buy >= 0.1) signal = "Winning";
      else if (r.volume >= bigQuery && (imp ?? 0) < 0.05) signal = "Visibility gap";
      else if (imp != null && imp >= 0.05 && (clk ?? 0) < imp * 0.7) signal = "Click gap";
      else if (clk != null && clk >= 0.05 && (buy ?? 0) < clk * 0.7) signal = "Conversion gap";
      return {
        ...r,
        share: { impressions: imp, clicks: clk, cartAdds: cart, purchases: buy },
        marketCtr: ratio(r.clicks.total, r.impressions.total),
        brandCtr: ratio(r.clicks.brand, r.impressions.brand),
        marketCvr: ratio(r.purchases.total, r.clicks.total),
        brandCvr: ratio(r.purchases.brand, r.clicks.brand),
        prevPurchaseShare: p ? share(p.purchases) : null,
        prevVolume: p?.volume ?? null,
        signal,
      };
    })
    .sort((a, b) => b.volume - a.volume || a.score - b.score);
}

/** Brand totals across all queries in the file: the funnel chart. */
export function sqpFunnel(rows: SqpRow[]) {
  const sum = (f: (r: SqpRow) => { total: number; brand: number }) => rows.reduce((t, r) => ({ total: t.total + f(r).total, brand: t.brand + f(r).brand }), { total: 0, brand: 0 });
  return (
    [
      ["Impressions", sum((r) => r.impressions)],
      ["Clicks", sum((r) => r.clicks)],
      ["Cart adds", sum((r) => r.cartAdds)],
      ["Purchases", sum((r) => r.purchases)],
    ] as const
  ).map(([stage, s]) => ({ stage, market: s.total, brand: s.brand, share: ratio(s.brand, s.total) }));
}

// ---------- Brand Analytics: Search Catalog Performance ----------

export function scpReport(rows: ScpRow[], prevRows: ScpRow[] | null, products: Product[], q = "") {
  const prev = new Map((prevRows ?? []).map((r) => [r.asin, r]));
  const byAsin = new Map(products.filter((p) => p.marketplace === "amazon").map((p) => [p.listingId, p]));
  return rows
    .map((r) => {
      const p = prev.get(r.asin);
      const product = byAsin.get(r.asin);
      return {
        ...r,
        title: r.title || product?.title || r.asin,
        sku: product?.sku ?? "",
        ctr: ratio(r.clicks, r.impressions),
        cartRate: ratio(r.cartAdds, r.clicks),
        cvr: ratio(r.purchases, r.clicks),
        prev: p ? { impressions: p.impressions, clicks: p.clicks, purchases: p.purchases, sales: p.sales, cvr: ratio(p.purchases, p.clicks) } : null,
      };
    })
    .filter((r) => matches(q, r.asin, r.title, r.sku))
    .sort((a, b) => b.impressions - a.impressions);
}

/** The dataset narrowed to one product (its sales, ads and campaigns). */
export function forProduct(d: Dataset, key: string): Dataset {
  const is = (x: { marketplace: MarketplaceId; sku: string }) => productKey(x) === key;
  const ads = d.ads.filter(is);
  const campaignIds = new Set(ads.map((a) => a.campaignId));
  return {
    range: d.range,
    products: d.products.filter(is),
    sales: d.sales.filter(is),
    ads,
    campaigns: d.campaigns.filter((c) => campaignIds.has(c.id) || c.skus.some((s) => `${c.marketplace}|${s}` === key)),
    keywords: d.keywords.filter((k) => campaignIds.has(k.campaignId)),
  };
}

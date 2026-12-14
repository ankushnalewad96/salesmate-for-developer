/**
 * KPI definitions. All ratios return null when the denominator is zero so the UI
 * can show "n/a" instead of Infinity / NaN.
 */
import { eachDay } from "./dates";
import type { AdDaily, Dataset, MarketplaceId, Product, SalesDaily } from "./types";

export const ratio = (num: number, den: number): number | null => (den > 0 ? num / den : null);

export interface AdTotals {
  impressions: number;
  clicks: number;
  spend: number;
  adSales: number;
  adOrders: number;
}

export interface AdMetrics extends AdTotals {
  ctr: number | null; // clicks / impressions
  cpc: number | null; // spend / clicks
  cvr: number | null; // ad orders / clicks
  acos: number | null; // spend / ad sales
  roas: number | null; // ad sales / spend
}

export function sumAds(rows: AdDaily[]): AdTotals {
  const t: AdTotals = { impressions: 0, clicks: 0, spend: 0, adSales: 0, adOrders: 0 };
  for (const r of rows) {
    t.impressions += r.impressions;
    t.clicks += r.clicks;
    t.spend += r.spend;
    t.adSales += r.adSales;
    t.adOrders += r.adOrders;
  }
  return t;
}

export function adMetrics(rows: AdDaily[]): AdMetrics {
  const t = sumAds(rows);
  return {
    ...t,
    ctr: ratio(t.clicks, t.impressions),
    cpc: ratio(t.spend, t.clicks),
    cvr: ratio(t.adOrders, t.clicks),
    acos: ratio(t.spend, t.adSales),
    roas: ratio(t.adSales, t.spend),
  };
}

/** Per-unit economics of a product, before advertising. */
export function unitCosts(p: Product) {
  const fees = p.price * p.referralFeePct + p.fulfilmentFee;
  return { fees, cogs: p.cogs, contribution: p.price - fees - p.cogs };
}

export interface ProfitBreakdown {
  revenue: number;
  cogs: number;
  marketplaceFees: number;
  refunds: number;
  adSpend: number;
  netProfit: number;
  margin: number | null;
}

export function profit(sales: SalesDaily[], ads: AdDaily[], products: Product[]): ProfitBreakdown {
  const byKey = new Map(products.map((p) => [`${p.marketplace}:${p.sku}`, p]));
  let revenue = 0,
    cogs = 0,
    fees = 0,
    refunds = 0;
  for (const s of sales) {
    const p = byKey.get(`${s.marketplace}:${s.sku}`);
    revenue += s.revenue;
    if (!p) continue;
    cogs += p.cogs * s.units;
    fees += (p.price * p.referralFeePct + p.fulfilmentFee) * s.units;
    // Returned units: refund the price, commission is reversed, fulfilment fee is not.
    refunds += s.returns * p.price - s.returns * p.price * p.referralFeePct;
  }
  const adSpend = sumAds(ads).spend;
  const netProfit = revenue - cogs - fees - refunds - adSpend;
  return { revenue, cogs, marketplaceFees: fees, refunds, adSpend, netProfit, margin: ratio(netProfit, revenue) };
}

export interface Kpis extends AdMetrics, ProfitBreakdown {
  orders: number;
  units: number;
  returns: number;
  sessions: number;
  aov: number | null; // revenue / orders
  organicSales: number; // revenue - ad sales
  tacos: number | null; // ad spend / total revenue
  adSalesShare: number | null; // ad sales / total revenue
  sessionCvr: number | null; // orders / sessions
  returnRate: number | null;
}

export function computeKpis(d: Pick<Dataset, "sales" | "ads" | "products">): Kpis {
  const ad = adMetrics(d.ads);
  const pr = profit(d.sales, d.ads, d.products);
  let orders = 0,
    units = 0,
    returns = 0,
    sessions = 0;
  for (const s of d.sales) {
    orders += s.orders;
    units += s.units;
    returns += s.returns;
    sessions += s.sessions;
  }
  return {
    ...ad,
    ...pr,
    orders,
    units,
    returns,
    sessions,
    aov: ratio(pr.revenue, orders),
    organicSales: Math.max(0, pr.revenue - ad.adSales),
    tacos: ratio(ad.spend, pr.revenue),
    adSalesShare: ratio(ad.adSales, pr.revenue),
    sessionCvr: ratio(orders, sessions),
    returnRate: ratio(returns, units),
  };
}

/** Relative change, e.g. 0.12 for +12%. Null when there is no base. */
export function delta(current: number | null, previous: number | null): number | null {
  if (current == null || previous == null || previous === 0) return null;
  return (current - previous) / Math.abs(previous);
}

export interface DailyPoint {
  date: string;
  revenue: number;
  adSales: number;
  organicSales: number;
  spend: number;
  acos: number | null;
  tacos: number | null;
}

export function dailySeries(d: Dataset): DailyPoint[] {
  const rev = new Map<string, number>();
  const ads = new Map<string, AdDaily[]>();
  for (const s of d.sales) rev.set(s.date, (rev.get(s.date) ?? 0) + s.revenue);
  for (const a of d.ads) {
    const list = ads.get(a.date) ?? [];
    list.push(a);
    ads.set(a.date, list);
  }
  return eachDay(d.range).map((date) => {
    const t = sumAds(ads.get(date) ?? []);
    const revenue = rev.get(date) ?? 0;
    return {
      date,
      revenue,
      adSales: t.adSales,
      organicSales: Math.max(0, revenue - t.adSales),
      spend: t.spend,
      acos: ratio(t.spend, t.adSales),
      tacos: ratio(t.spend, revenue),
    };
  });
}

export function kpisByMarketplace(d: Dataset): { marketplace: MarketplaceId; kpis: Kpis }[] {
  const ids = Array.from(new Set(d.products.map((p) => p.marketplace)));
  return ids.map((mp) => ({
    marketplace: mp,
    kpis: computeKpis({
      sales: d.sales.filter((s) => s.marketplace === mp),
      ads: d.ads.filter((a) => a.marketplace === mp),
      products: d.products.filter((p) => p.marketplace === mp),
    }),
  }));
}

export interface ProductRow {
  product: Product;
  kpis: Kpis;
  avgDailyUnits: number;
  /** Days until stock runs out at the current sales velocity (on-hand only) */
  daysOfCover: number | null;
}

export function productRows(d: Dataset): ProductRow[] {
  const days = eachDay(d.range).length;
  return d.products.map((p) => {
    const match = (x: { marketplace: MarketplaceId; sku: string }) => x.marketplace === p.marketplace && x.sku === p.sku;
    const kpis = computeKpis({ sales: d.sales.filter(match), ads: d.ads.filter(match), products: [p] });
    const avgDailyUnits = kpis.units / days;
    return { product: p, kpis, avgDailyUnits, daysOfCover: avgDailyUnits > 0 ? p.stock / avgDailyUnits : null };
  });
}

export function groupAds<K extends string>(rows: AdDaily[], key: (r: AdDaily) => K): Map<K, AdMetrics> {
  const groups = new Map<K, AdDaily[]>();
  for (const r of rows) {
    const k = key(r);
    const list = groups.get(k) ?? [];
    list.push(r);
    groups.set(k, list);
  }
  return new Map(Array.from(groups, ([k, v]) => [k, adMetrics(v)]));
}

/**
 * Typical share of a day's ad spend and sales falling in each hour (IST),
 * used to project daily ad reports onto an hour-of-day heatmap. Live Amazon
 * data replaces this with the hourly Marketing Stream feed.
 */
const HOURLY_SPEND = [1, 0.6, 0.4, 0.3, 0.3, 0.5, 1.2, 2.4, 3.6, 4.6, 5.4, 5.8, 6, 5.9, 5.6, 5.4, 5.6, 6, 6.4, 7, 7.4, 7.2, 5.4, 2.9];
const HOURLY_SALES = [0.8, 0.4, 0.2, 0.2, 0.2, 0.4, 1, 2, 3.2, 4.4, 5.3, 5.8, 6.2, 6.2, 5.8, 5.5, 5.8, 6.4, 7.1, 8, 8.6, 8.1, 5.6, 2.8];

export interface HeatCell {
  dow: number; // 0 = Sunday
  hour: number;
  spend: number;
  adSales: number;
  roas: number | null;
}

export function hourlyHeatmap(rows: AdDaily[]): HeatCell[] {
  const sumS = HOURLY_SPEND.reduce((a, b) => a + b, 0);
  const sumR = HOURLY_SALES.reduce((a, b) => a + b, 0);
  const byDow = Array.from({ length: 7 }, () => ({ spend: 0, adSales: 0 }));
  for (const r of rows) {
    const dow = new Date(`${r.date}T00:00:00Z`).getUTCDay();
    byDow[dow].spend += r.spend;
    byDow[dow].adSales += r.adSales;
  }
  const cells: HeatCell[] = [];
  byDow.forEach((d, dow) => {
    for (let hour = 0; hour < 24; hour++) {
      const spend = (d.spend * HOURLY_SPEND[hour]) / sumS;
      const adSales = (d.adSales * HOURLY_SALES[hour]) / sumR;
      cells.push({ dow, hour, spend, adSales, roas: ratio(adSales, spend) });
    }
  });
  return cells;
}

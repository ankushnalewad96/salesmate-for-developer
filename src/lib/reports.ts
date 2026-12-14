/**
 * Report builders shared by the Ad Report pages and CSV export. Pure functions
 * over a Dataset so they are easy to test and render identically everywhere.
 */
import { adMetrics, groupAds, ratio, type AdMetrics } from "./kpi";
import { parseISODate } from "./dates";
import type { AdDaily, Dataset, MarketplaceId, SalesDaily } from "./types";

export type Granularity = "D" | "W" | "M";
export const METRICS = {
  spend: { label: "Ad spend", kind: "money", goodWhen: "down" },
  adSales: { label: "Ad sales", kind: "money", goodWhen: "up" },
  acos: { label: "ACoS", kind: "pct", goodWhen: "down" },
  roas: { label: "ROAS", kind: "x", goodWhen: "up" },
  impressions: { label: "Impressions", kind: "count", goodWhen: "up" },
  clicks: { label: "Clicks", kind: "count", goodWhen: "up" },
  ctr: { label: "CTR", kind: "pct", goodWhen: "up" },
  cpc: { label: "CPC", kind: "money2", goodWhen: "down" },
  adOrders: { label: "Ad purchases", kind: "count", goodWhen: "up" },
  cvr: { label: "Conversion rate", kind: "pct", goodWhen: "up" },
} as const;
export type MetricKey = keyof typeof METRICS;
export const isMetric = (v: unknown): v is MetricKey => typeof v === "string" && v in METRICS;
export const isGranularity = (v: unknown): v is Granularity => v === "D" || v === "W" || v === "M";

/** Start of the period a date falls in: the day, the Monday of its week, or the 1st of its month. */
export function periodStart(date: string, g: Granularity): string {
  if (g === "D") return date;
  if (g === "M") return `${date.slice(0, 7)}-01`;
  const d = parseISODate(date);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(d.getTime() - dow * 86_400_000).toISOString().slice(0, 10);
}

export interface TrendPoint extends AdMetrics {
  period: string;
}

/** Ad metrics per day/week/month, every period in the range present (zeros where empty). */
export function adTrend(rows: AdDaily[], range: { from: string; to: string }, g: Granularity): TrendPoint[] {
  const by = new Map<string, AdDaily[]>();
  for (let d = range.from; d <= range.to; d = new Date(parseISODate(d).getTime() + 86_400_000).toISOString().slice(0, 10)) by.set(periodStart(d, g), by.get(periodStart(d, g)) ?? []);
  for (const r of rows) by.get(periodStart(r.date, g))?.push(r);
  return Array.from(by, ([period, rs]) => ({ period, ...adMetrics(rs) })).sort((a, b) => a.period.localeCompare(b.period));
}

/** Several entities' metric over time, for "trend of the top N" charts. */
export function topTrend(rows: AdDaily[], range: { from: string; to: string }, g: Granularity, key: (r: AdDaily) => string, keys: string[], metric: MetricKey) {
  const series = keys.map((k) => ({ key: k, points: adTrend(rows.filter((r) => key(r) === k), range, g) }));
  const periods = series[0]?.points.map((p) => p.period) ?? adTrend([], range, g).map((p) => p.period);
  return periods.map((period, i) => {
    const row: Record<string, string | number | null> = { period };
    for (const s of series) row[s.key] = s.points[i]?.[metric] ?? null;
    return row;
  });
}

export interface Row<K = string> {
  key: K;
  m: AdMetrics;
  prev: AdMetrics | null;
}

function withPrevious<K extends string>(cur: Map<K, AdMetrics>, prev: Map<K, AdMetrics> | null): Row<K>[] {
  return Array.from(cur, ([key, m]) => ({ key, m, prev: prev?.get(key) ?? null })).sort((a, b) => b.m.spend - a.m.spend || b.m.adSales - a.m.adSales);
}

const matches = (q: string, ...fields: (string | undefined)[]) => !q || fields.some((f) => f?.toLowerCase().includes(q.toLowerCase()));

export function searchTermReport(cur: Dataset, prev: Dataset | null, q = "") {
  const key = (r: AdDaily) => `${r.marketplace}|${r.searchTerm}`;
  const keep = (r: AdDaily) => !!r.searchTerm && matches(q, r.searchTerm);
  return withPrevious(groupAds(cur.ads.filter(keep), key), prev ? groupAds(prev.ads.filter(keep), key) : null).map((r) => {
    const [mp, term] = r.key.split("|") as [MarketplaceId, string];
    const signal = r.m.adOrders === 0 && r.m.clicks >= 20 ? "Wasted spend" : r.m.acos != null && r.m.acos < 0.2 && r.m.adOrders >= 3 ? "Winner" : null;
    return { ...r, mp, term, signal };
  });
}

export function advertisedProductReport(cur: Dataset, prev: Dataset | null, q = "") {
  const product = new Map(cur.products.map((p) => [`${p.marketplace}|${p.sku}`, p]));
  const key = (r: AdDaily) => `${r.marketplace}|${r.sku || "(unattributed)"}`;
  const keep = (r: AdDaily) => matches(q, r.sku, product.get(`${r.marketplace}|${r.sku}`)?.title, product.get(`${r.marketplace}|${r.sku}`)?.listingId);
  return withPrevious(groupAds(cur.ads.filter(keep), key), prev ? groupAds(prev.ads.filter(keep), key) : null).map((r) => {
    const [mp, sku] = r.key.split("|") as [MarketplaceId, string];
    const p = product.get(r.key);
    return { ...r, mp, sku, title: p?.title ?? (sku === "(unattributed)" ? "Not mapped to a product" : sku), asin: p?.listingId ?? "" };
  });
}

export function targetingReport(cur: Dataset, prev: Dataset | null, q = "") {
  const kw = new Map(cur.keywords.map((k) => [k.id, k]));
  const camp = new Map(cur.campaigns.map((c) => [c.id, c]));
  const key = (r: AdDaily) => r.keywordId || `campaign:${r.campaignId}`;
  const label = (r: AdDaily) => kw.get(r.keywordId)?.text ?? "";
  const keep = (r: AdDaily) => matches(q, label(r), camp.get(r.campaignId)?.name);
  // The same keyword and match type live in more than one enabled campaign: they bid against each other.
  const dupKey = (k: { marketplace: string; text: string; matchType: string }) => `${k.marketplace}|${k.text.toLowerCase()}|${k.matchType}`;
  const copies = new Map<string, number>();
  for (const k of cur.keywords) if (k.state === "enabled" && k.matchType !== "auto") copies.set(dupKey(k), (copies.get(dupKey(k)) ?? 0) + 1);
  return withPrevious(groupAds(cur.ads.filter(keep), key), prev ? groupAds(prev.ads.filter(keep), key) : null).map((r) => {
    const k = kw.get(r.key);
    const c = camp.get(k?.campaignId ?? r.key.replace(/^campaign:/, ""));
    const duplicates = k && k.matchType !== "auto" ? (copies.get(dupKey(k)) ?? 1) : 1;
    return { ...r, target: k?.text ?? "(campaign total)", matchType: k?.matchType ?? "", bid: k?.bid ?? null, campaign: c?.name ?? "", mp: (k?.marketplace ?? c?.marketplace ?? "amazon") as MarketplaceId, duplicates };
  });
}

export function campaignReport(cur: Dataset, prev: Dataset | null, q = "") {
  const keep = (r: AdDaily) => matches(q, cur.campaigns.find((c) => c.id === r.campaignId)?.name);
  const grouped = groupAds(cur.ads.filter(keep), (r) => r.campaignId);
  const prevGrouped = prev ? groupAds(prev.ads, (r) => r.campaignId) : null;
  return cur.campaigns
    .filter((c) => matches(q, c.name))
    .map((c) => ({ key: c.id, c, m: grouped.get(c.id) ?? adMetrics([]), prev: prevGrouped?.get(c.id) ?? null }))
    .sort((a, b) => b.m.spend - a.m.spend);
}

/** Ad vs organic sales per product: how dependent each product is on advertising. */
export function salesDistribution(cur: Dataset, q = "") {
  const rev = new Map<string, number>();
  for (const s of cur.sales) rev.set(`${s.marketplace}|${s.sku}`, (rev.get(`${s.marketplace}|${s.sku}`) ?? 0) + s.revenue);
  const ad = groupAds<string>(cur.ads.filter((r) => r.sku), (r) => `${r.marketplace}|${r.sku}`);
  const product = new Map(cur.products.map((p) => [`${p.marketplace}|${p.sku}`, p]));
  const keys = new Set([...rev.keys(), ...ad.keys()]);
  return Array.from(keys)
    .map((key) => {
      const [mp, sku] = key.split("|") as [MarketplaceId, string];
      const total = rev.get(key) ?? 0;
      const a = ad.get(key);
      const adSales = Math.min(a?.adSales ?? 0, total || (a?.adSales ?? 0));
      return { key, mp, sku, title: product.get(key)?.title ?? sku, total, adSales, organic: Math.max(0, total - adSales), spend: a?.spend ?? 0, adShare: ratio(adSales, total), tacos: ratio(a?.spend ?? 0, total) };
    })
    .filter((r) => matches(q, r.sku, r.title))
    .sort((a, b) => b.total - a.total);
}

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const HEAT_METRICS = ["impressions", "clicks", "acos", "roas", "adSales", "spend", "adOrders"] as const;
export type HeatMetric = (typeof HEAT_METRICS)[number];

/**
 * Week-by-weekday grid of a metric, from daily data (rows: weeks starting Monday).
 * Shows which weekdays convert and how that changes week to week.
 */
export function weekdayHeatmap(rows: AdDaily[], range: { from: string; to: string }, metric: HeatMetric) {
  const byDay = new Map<string, AdDaily[]>();
  for (const r of rows) byDay.set(r.date, [...(byDay.get(r.date) ?? []), r]);
  const weeks = new Map<string, (number | null)[]>();
  for (let d = range.from; d <= range.to; d = new Date(parseISODate(d).getTime() + 86_400_000).toISOString().slice(0, 10)) {
    const w = periodStart(d, "W");
    if (!weeks.has(w)) weeks.set(w, Array(7).fill(null));
    const dow = (parseISODate(d).getUTCDay() + 6) % 7;
    const rs = byDay.get(d) ?? [];
    weeks.get(w)![dow] = rs.length ? adMetrics(rs)[metric] : null;
  }
  // Weekday totals across the period (the bottom "All weeks" row).
  const byDow: AdDaily[][] = Array.from({ length: 7 }, () => []);
  for (const r of rows) byDow[(parseISODate(r.date).getUTCDay() + 6) % 7].push(r);
  return { weeks: Array.from(weeks, ([week, values]) => ({ week, values })), total: byDow.map((rs) => (rs.length ? adMetrics(rs)[metric] : null)) };
}

export function salesTrend(sales: SalesDaily[], ads: AdDaily[], range: { from: string; to: string }, g: Granularity) {
  const out = new Map<string, { period: string; revenue: number; adSales: number; organic: number; units: number }>();
  for (const p of adTrend([], range, g)) out.set(p.period, { period: p.period, revenue: 0, adSales: 0, organic: 0, units: 0 });
  for (const s of sales) {
    const p = out.get(periodStart(s.date, g));
    if (p) {
      p.revenue += s.revenue;
      p.units += s.units;
    }
  }
  for (const a of ads) {
    const p = out.get(periodStart(a.date, g));
    if (p) p.adSales += a.adSales;
  }
  for (const p of out.values()) p.organic = Math.max(0, p.revenue - p.adSales);
  return Array.from(out.values());
}

export type PairVerdict = "good" | "bad" | "watch";

/**
 * Good & bad pairs: every product × search term combination with ads on it.
 * Good pairs sell at or under the target ACoS; bad pairs take clicks without orders,
 * or sell at more than twice the target. Scale the good, negate the bad.
 */
export function pairsReport(cur: Dataset, prev: Dataset | null, q = "", targetAcos = 0.25) {
  const product = new Map(cur.products.map((p) => [`${p.marketplace}|${p.sku}`, p]));
  const kw = new Map(cur.keywords.map((k) => [k.id, k]));
  const term = (r: AdDaily) => r.searchTerm || kw.get(r.keywordId)?.text || "";
  const key = (r: AdDaily) => `${r.marketplace}|${r.sku}|${term(r)}`;
  const keep = (r: AdDaily) => !!r.sku && !!term(r) && matches(q, term(r), r.sku, product.get(`${r.marketplace}|${r.sku}`)?.title);
  const campaigns = new Map<string, Set<string>>();
  for (const r of cur.ads) if (keep(r)) (campaigns.get(key(r)) ?? campaigns.set(key(r), new Set()).get(key(r))!).add(r.campaignId);
  return withPrevious(groupAds(cur.ads.filter(keep), key), prev ? groupAds(prev.ads.filter(keep), key) : null).map((r) => {
    const [mp, sku, ...rest] = r.key.split("|");
    const t = rest.join("|");
    const p = product.get(`${mp}|${sku}`);
    const m = r.m;
    let verdict: PairVerdict = "watch";
    let reason = "Not enough data to judge yet";
    if (m.adOrders === 0 && m.clicks >= 10) {
      verdict = "bad";
      reason = `${m.clicks} clicks, no orders`;
    } else if (m.acos != null && m.acos > targetAcos * 2 && m.spend >= 200) {
      verdict = "bad";
      reason = `ACoS ${(m.acos * 100).toFixed(0)}%, more than twice the ${(targetAcos * 100).toFixed(0)}% target`;
    } else if (m.acos != null && m.acos <= targetAcos && m.adOrders >= 2) {
      verdict = "good";
      reason = `${m.adOrders} orders at ${(m.acos * 100).toFixed(0)}% ACoS`;
    }
    return { ...r, mp: mp as MarketplaceId, sku, term: t, title: p?.title ?? sku, asin: p?.listingId ?? "", campaigns: campaigns.get(r.key)?.size ?? 0, verdict, reason };
  });
}

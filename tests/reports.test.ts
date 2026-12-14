import { describe, expect, it } from "vitest";
import { parseFilters } from "@/lib/filters";
import { adTrend, advertisedProductReport, periodStart, salesDistribution, searchTermReport, targetingReport, topTrend, weekdayHeatmap } from "@/lib/reports";
import { applyTagFilter, type TagIndex } from "@/lib/services/tags";
import type { AdDaily, Dataset } from "@/lib/types";

const ad = (date: string, campaignId: string, term: string, sku: string, spend: number, adSales: number, clicks = 10, adOrders = 1): AdDaily => ({ date, marketplace: "amazon", campaignId, keywordId: `kw-${campaignId}`, searchTerm: term, sku, impressions: clicks * 50, clicks, spend, adSales, adOrders });

const ds = (ads: AdDaily[]): Dataset => ({
  range: { from: "2026-12-01", to: "2026-12-14" },
  products: [
    { marketplace: "amazon", sku: "A", listingId: "B0A", title: "Kurta A", category: "", price: 1000, cogs: 0, referralFeePct: 0.15, fulfilmentFee: 70, stock: 10, inboundStock: 0, buyBoxPct: null, rank: null },
    { marketplace: "amazon", sku: "B", listingId: "B0B", title: "Kurta B", category: "", price: 500, cogs: 0, referralFeePct: 0.15, fulfilmentFee: 70, stock: 10, inboundStock: 0, buyBoxPct: null, rank: null },
  ],
  sales: [
    { date: "2026-12-07", marketplace: "amazon", sku: "A", orders: 4, units: 4, revenue: 4000, returns: 0, sessions: 100 },
    { date: "2026-12-08", marketplace: "amazon", sku: "B", orders: 2, units: 2, revenue: 1000, returns: 0, sessions: 50 },
  ],
  campaigns: [
    { id: "c1", marketplace: "amazon", name: "Kurta A exact", type: "Sponsored Products", state: "enabled", dailyBudget: 500, targetAcos: 0.3, skus: ["A"] },
    { id: "c2", marketplace: "amazon", name: "Kurta B auto", type: "Sponsored Products", state: "enabled", dailyBudget: 300, targetAcos: 0.3, skus: ["B"] },
  ],
  keywords: [
    { id: "kw-c1", marketplace: "amazon", campaignId: "c1", text: "cotton kurta", matchType: "exact", bid: 8, state: "enabled" },
    { id: "kw-c2", marketplace: "amazon", campaignId: "c2", text: "(auto targeting)", matchType: "auto", bid: 5, state: "enabled" },
  ],
  ads,
});

describe("reports", () => {
  it("buckets dates into weeks (Monday) and months", () => {
    expect(periodStart("2026-12-13", "W")).toBe("2026-12-07"); // Sunday -> Monday before
    expect(periodStart("2026-12-07", "W")).toBe("2026-12-07");
    expect(periodStart("2026-12-13", "M")).toBe("2026-12-01");
  });

  it("fills every period in the range", () => {
    const t = adTrend([ad("2026-12-03", "c1", "x", "A", 100, 300)], { from: "2026-12-01", to: "2026-12-05" }, "D");
    expect(t.map((p) => p.period)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
    expect(t[2]).toMatchObject({ spend: 100, adSales: 300, acos: 100 / 300 });
    expect(t[0].acos).toBeNull();
  });

  it("compares search terms with the previous period", () => {
    const cur = ds([ad("2026-12-08", "c1", "cotton kurta", "A", 100, 500), ad("2026-12-09", "c2", "kurta set", "B", 300, 0, 25, 0)]);
    const prev = ds([ad("2026-11-28", "c1", "cotton kurta", "A", 100, 250)]);
    const rows = searchTermReport(cur, prev);
    expect(rows[0]).toMatchObject({ term: "kurta set", signal: "Wasted spend", prev: null });
    expect(rows[1].m.acos).toBeCloseTo(0.2);
    expect(rows[1].prev?.acos).toBeCloseTo(0.4);
    expect(searchTermReport(cur, prev, "SET")).toHaveLength(1);
  });

  it("builds product, targeting and distribution reports", () => {
    const cur = ds([ad("2026-12-07", "c1", "cotton kurta", "A", 100, 1000), ad("2026-12-08", "c2", "kurta", "B", 50, 0)]);
    expect(advertisedProductReport(cur, null).map((r) => [r.sku, r.title, r.asin])).toEqual([["A", "Kurta A", "B0A"], ["B", "Kurta B", "B0B"]]);
    expect(targetingReport(cur, null)[0]).toMatchObject({ target: "cotton kurta", matchType: "exact", bid: 8, campaign: "Kurta A exact" });
    const dist = salesDistribution(cur);
    expect(dist[0]).toMatchObject({ sku: "A", total: 4000, adSales: 1000, organic: 3000, adShare: 0.25, tacos: 0.025 });
    const tt = topTrend(cur.ads, { from: "2026-12-07", to: "2026-12-08" }, "D", (r) => r.campaignId, ["c1", "c2"], "spend");
    expect(tt).toEqual([{ period: "2026-12-07", c1: 100, c2: 0 }, { period: "2026-12-08", c1: 0, c2: 50 }]);
  });

  it("lays out a week × weekday heatmap with NA for days without data", () => {
    const h = weekdayHeatmap([ad("2026-12-07", "c1", "x", "A", 100, 400), ad("2026-12-13", "c1", "x", "A", 50, 100)], { from: "2026-12-07", to: "2026-12-14" }, "acos");
    expect(h.weeks.map((w) => w.week)).toEqual(["2026-12-07", "2026-12-14"]);
    expect(h.weeks[0].values[0]).toBeCloseTo(0.25); // Monday
    expect(h.weeks[0].values[6]).toBeCloseTo(0.5); // Sunday
    expect(h.weeks[0].values[1]).toBeNull();
  });

  it("filters a dataset by tag", () => {
    const cur = ds([ad("2026-12-07", "c1", "x", "A", 100, 400), ad("2026-12-08", "c2", "y", "B", 50, 0)]);
    const idx: TagIndex = { all: ["Hero"], byEntity: new Map([["product:A", ["Hero"]]]) };
    const f = applyTagFilter(cur, idx, "Hero");
    expect(f.products.map((p) => p.sku)).toEqual(["A"]);
    expect(f.campaigns.map((c) => c.id)).toEqual(["c1"]);
    expect(f.ads).toHaveLength(1);
    expect(f.sales.map((s) => s.sku)).toEqual(["A"]);
    expect(applyTagFilter(cur, idx, null)).toBe(cur);
  });

  it("parses custom ranges and computes the comparison period", () => {
    const f = parseFilters({ from: "2026-12-01", to: "2026-12-10", tag: "Hero", q: " kurta " });
    expect(f).toMatchObject({ days: 0, range: { from: "2026-12-01", to: "2026-12-10" }, compare: { from: "2026-11-21", to: "2026-11-30" }, tag: "Hero", q: "kurta" });
    expect(parseFilters({ from: "2026-12-10", to: "2026-12-01" }).days).toBe(30);
  });
});

import { describe, expect, it } from "vitest";
import { addDays, daysBetween, lastNDays, previousPeriod } from "@/lib/dates";
import { adMetrics, computeKpis, delta, profit, ratio } from "@/lib/kpi";
import type { AdDaily, Product, SalesDaily } from "@/lib/types";

const product: Product = {
  marketplace: "amazon", sku: "A", listingId: "B0X", title: "A", category: "c",
  price: 1000, cogs: 300, referralFeePct: 0.1, fulfilmentFee: 50, stock: 100, inboundStock: 0, buyBoxPct: 1, rank: 1,
};
const sale = (o: Partial<SalesDaily> = {}): SalesDaily => ({ date: "2026-01-01", marketplace: "amazon", sku: "A", orders: 10, units: 10, revenue: 10_000, returns: 0, sessions: 100, ...o });
const ad = (o: Partial<AdDaily> = {}): AdDaily => ({ date: "2026-01-01", marketplace: "amazon", campaignId: "c", keywordId: "k", searchTerm: "t", sku: "A", impressions: 1000, clicks: 50, spend: 1000, adSales: 4000, adOrders: 4, ...o });

describe("ratios", () => {
  it("returns null on zero denominators", () => {
    expect(ratio(5, 0)).toBeNull();
    expect(delta(10, 0)).toBeNull();
    expect(delta(12, 10)).toBeCloseTo(0.2);
  });
});

describe("ad metrics", () => {
  it("computes ACoS, ROAS, CTR, CPC, CVR", () => {
    const m = adMetrics([ad(), ad({ spend: 500, adSales: 0, adOrders: 0, clicks: 50 })]);
    expect(m.spend).toBe(1500);
    expect(m.acos).toBeCloseTo(1500 / 4000);
    expect(m.roas).toBeCloseTo(4000 / 1500);
    expect(m.ctr).toBeCloseTo(100 / 2000);
    expect(m.cpc).toBeCloseTo(15);
    expect(m.cvr).toBeCloseTo(4 / 100);
  });
  it("has null ACoS with no ad sales", () => {
    expect(adMetrics([ad({ adSales: 0 })]).acos).toBeNull();
  });
});

describe("profit and TACoS", () => {
  it("subtracts COGS, fees, refunds and ad spend", () => {
    const p = profit([sale({ returns: 1 })], [ad()], [product]);
    // fees per unit = 1000*0.1 + 50 = 150; refunds = 1000 - 100 (commission reversed)
    expect(p.cogs).toBe(3000);
    expect(p.marketplaceFees).toBe(1500);
    expect(p.refunds).toBe(900);
    expect(p.netProfit).toBe(10_000 - 3000 - 1500 - 900 - 1000);
  });
  it("computes TACoS on total revenue and organic sales", () => {
    const k = computeKpis({ sales: [sale()], ads: [ad()], products: [product] });
    expect(k.tacos).toBeCloseTo(0.1);
    expect(k.organicSales).toBe(6000);
    expect(k.aov).toBe(1000);
  });
});

describe("dates", () => {
  it("builds previous period of equal length", () => {
    const r = lastNDays(30, "2026-03-31");
    expect(daysBetween(r)).toBe(30);
    const p = previousPeriod(r);
    expect(daysBetween(p)).toBe(30);
    expect(addDays(p.to, 1)).toBe(r.from);
  });
});

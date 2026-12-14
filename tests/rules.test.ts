import { describe, expect, it } from "vitest";
import { loadDataset } from "@/lib/data";
import { lastNDays, previousPeriod } from "@/lib/dates";
import { buildAlerts } from "@/lib/alerts";
import { computeKpis } from "@/lib/kpi";
import { DEFAULT_RULES, evaluateAll, evaluateRule, type Rule } from "@/lib/rules";
import type { Dataset } from "@/lib/types";

const range = lastNDays(30, "2026-11-30");

function tiny(): Dataset {
  return {
    range: { from: "2026-01-01", to: "2026-01-01" },
    products: [{ marketplace: "amazon", sku: "A", listingId: "x", title: "A", category: "c", price: 500, cogs: 100, referralFeePct: 0.1, fulfilmentFee: 40, stock: 10, inboundStock: 0, buyBoxPct: 1, rank: 1 }],
    sales: [{ date: "2026-01-01", marketplace: "amazon", sku: "A", orders: 5, units: 5, revenue: 2500, returns: 0, sessions: 50 }],
    campaigns: [{ id: "c1", marketplace: "amazon", name: "C1", type: "Sponsored Products", state: "enabled", dailyBudget: 1000, targetAcos: 0.25, skus: ["A"] }],
    keywords: [{ id: "k1", marketplace: "amazon", campaignId: "c1", text: "a", matchType: "exact", bid: 10, state: "enabled" }],
    ads: [{ date: "2026-01-01", marketplace: "amazon", campaignId: "c1", keywordId: "k1", searchTerm: "a", sku: "A", impressions: 1000, clicks: 20, spend: 200, adSales: 400, adOrders: 1 }],
  };
}
const rule = (id: string) => DEFAULT_RULES.find((r) => r.id === id)! as Rule;

describe("rules", () => {
  it("lowers bids when ACoS is above target, capped by max change", () => {
    const [a] = evaluateRule(rule("r-bids"), tiny()); // ACoS 50% vs 25% target -> -20% cap
    expect(a.action).toBe("set_bid");
    expect(a.to).toBe(8);
  });
  it("pauses campaigns for SKUs about to stock out", () => {
    const [a] = evaluateRule(rule("r-stock"), tiny()); // 10 units / 5 per day = 2 days
    expect(a).toMatchObject({ action: "pause", entityId: "c1" });
  });
  it("does nothing when disabled", () => {
    expect(evaluateRule({ ...rule("r-bids"), enabled: false }, tiny())).toEqual([]);
  });
  it("finds actions for every default rule on sample data", async () => {
    const d = await loadDataset(range);
    // Revive needs keywords that went quiet, and the whitelist rule changes nothing itself: both are tested below.
    for (const r of DEFAULT_RULES.filter((x) => x.type !== "revive_keywords" && x.type !== "protect_winners")) expect(evaluateRule(r, d).length, r.id).toBeGreaterThan(0);
  });

  it("revives keywords that converted and then went quiet", async () => {
    const d = await loadDataset(range);
    const kw = d.keywords.find((k) => k.state === "enabled" && d.ads.some((a) => a.keywordId === k.id && a.adOrders > 0))!;
    const dates = Array.from(new Set(d.ads.map((a) => a.date))).sort();
    const cutoff = dates[dates.length - 3];
    const quiet = { ...d, ads: d.ads.filter((a) => !(a.keywordId === kw.id && a.date >= cutoff)) };
    const rule = DEFAULT_RULES.find((r) => r.type === "revive_keywords")!;
    const loose = { ...rule, params: { ...rule.params, maxAcos: 5, minOrders: 1 } } as typeof rule;
    const out = evaluateRule(loose, quiet);
    const mine = out.find((a) => a.entityId === kw.id);
    expect(mine?.action).toBe("set_bid");
    expect(Number(mine?.to)).toBeGreaterThan(kw.bid);
    expect(evaluateRule(loose, d).some((a) => a.entityId === kw.id)).toBe(false);
  });

  it("never negates or pauses terms the whitelist protects", async () => {
    const d = await loadDataset(range);
    const negate = DEFAULT_RULES.find((r) => r.type === "negate_search_terms")!;
    const loose = { ...negate, params: { minClicks: 1, maxOrders: 1000 } } as typeof negate;
    const all = evaluateAll([loose], d)[0].actions;
    const withProtect = evaluateAll([loose, DEFAULT_RULES.find((r) => r.type === "protect_winners")!], d)[0].actions;
    expect(withProtect.length).toBeLessThan(all.length);
    expect(withProtect.length).toBeGreaterThan(0);
  });
});

describe("sample data", () => {
  it("is deterministic and internally consistent", async () => {
    const a = await loadDataset(range);
    const b = await loadDataset(range);
    expect(computeKpis(a)).toEqual(computeKpis(b));
    const k = computeKpis(a);
    expect(k.adSales).toBeLessThan(k.revenue);
    expect(k.acos!).toBeGreaterThan(0.1);
    expect(k.acos!).toBeLessThan(0.6);
    expect(k.netProfit).toBeGreaterThan(0);
  });
  it("raises inventory alerts", async () => {
    const alerts = buildAlerts(await loadDataset(range), await loadDataset(previousPeriod(range)));
    expect(alerts.some((x) => x.id.startsWith("stock:"))).toBe(true);
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AmazonReportsConnector, apportion, detectAmazonReport, parseBusinessByDate, type AmazonReportKind } from "@/lib/connectors/amazon/reports";
import type { ReportFile, ReportSource } from "@/lib/connectors/report-source";
import { readXlsx, reportText } from "@/lib/connectors/xlsx";

const dir = path.join(import.meta.dirname, "fixtures", "amazon");
const load = (name: string) => reportText(new Uint8Array(readFileSync(path.join(dir, name))));

const FILES = {
  child: "BusinessReport-child-item.csv",
  byDate: "BusinessReport-by-date.csv",
  terms: "Sponsored_Products_Search_term_report.xlsx",
  products: "Sponsored_Products_Advertised_product_report.csv",
  campaigns: "Sponsored_Products_Campaign_report.csv",
  orders: "All_Orders.txt",
  listings: "Active_Listings_Report.txt",
};

function source(names: string[]): ReportSource {
  const files: ReportFile[] = names.map((n) => {
    const content = load(n);
    return { name: n, kind: detectAmazonReport(content) ?? "unknown", content };
  });
  return { list: async (kind) => files.filter((f) => f.kind === kind) };
}

const RANGE = { from: "2026-12-01", to: "2026-12-14" };
const sum = <T,>(rows: T[], f: (r: T) => number) => Math.round(rows.reduce((a, r) => a + f(r), 0) * 100) / 100;

describe("Amazon report uploads", () => {
  it("detects each Seller Central / Ads console report from its headers", () => {
    const expected: Record<string, AmazonReportKind> = {
      [FILES.child]: "amazon_business_asin",
      [FILES.byDate]: "amazon_business_date",
      [FILES.terms]: "amazon_ads_search_terms",
      [FILES.products]: "amazon_ads_products",
      [FILES.campaigns]: "amazon_ads_campaigns",
      [FILES.orders]: "amazon_orders",
      [FILES.listings]: "amazon_listings",
    };
    for (const [name, kind] of Object.entries(expected)) expect(detectAmazonReport(load(name)), name).toBe(kind);
    expect(detectAmazonReport("foo,bar\n1,2")).toBeNull();
  });

  it("reads XLSX, including date-formatted cells and text", () => {
    const rows = readXlsx(new Uint8Array(readFileSync(path.join(dir, FILES.terms))));
    expect(rows[0][0]).toBe("Date");
    expect(rows[0][15]).toBe("7 Day Total Sales (₹)");
    expect(rows[1][0]).toBe("2026-12-10");
    expect(rows[3][9]).toBe("blue kurta");
    expect(rows[4][9]).toBe("blue kurta & dupatta");
  });

  it("parses day-first dates and switches to month-first when a column needs it", () => {
    expect(parseBusinessByDate(load(FILES.byDate)).map((d) => d.date)).toEqual(["2026-12-10", "2026-12-11", "2026-12-12"]);
    const us = parseBusinessByDate('"Date","Ordered Product Sales"\n"12/1/2026","₹10"\n"12/13/2026","₹20"');
    expect(us.map((d) => d.date)).toEqual(["2026-12-01", "2026-12-13"]);
  });

  it("apportions integers so parts add up", () => {
    expect(apportion(7, [3, 1])).toEqual([5, 2]);
    expect(apportion(1, [1, 1, 1])).toEqual([1, 0, 0]);
    expect(apportion(5, [0, 0])).toEqual([0, 0]);
  });

  it("builds daily per-SKU sales from Business Reports when there is no order report", async () => {
    const c = new AmazonReportsConnector(source([FILES.child, FILES.byDate]));
    const sales = await c.getSales(RANGE);
    expect(sum(sales, (s) => s.revenue)).toBe(24430.58);
    expect(sum(sales, (s) => s.units)).toBe(27);
    expect(sum(sales, (s) => s.sessions)).toBe(400);
    // Blue has 75% of child-item sales
    const blue10 = sales.find((s) => s.date === "2026-12-10" && s.sku === "AV-KURTA-BLU")!;
    expect(blue10.revenue).toBe(9000);
    expect(blue10.units).toBe(9);
    for (const s of sales) for (const k of ["orders", "units", "returns", "sessions"] as const) expect(Number.isInteger(s[k])).toBe(true);
    const products = await c.getProducts();
    expect(products.find((p) => p.sku === "AV-KURTA-BLU")).toMatchObject({ listingId: "B0CHILD001", title: "Aviya Cotton Kurta, Blue", price: 1000, buyBoxPct: 0.985 });
  });

  it("prefers the All Orders report for exact sales, with sessions from Business Reports", async () => {
    const c = new AmazonReportsConnector(source([FILES.child, FILES.byDate, FILES.orders, FILES.listings]));
    const sales = await c.getSales(RANGE);
    const on = (d: string, sku: string) => sales.find((s) => s.date === d && s.sku === sku);
    expect(on("2026-12-10", "AV-KURTA-BLU")).toMatchObject({ orders: 1, units: 2, revenue: 2000 });
    // 20:00 UTC on the 10th is the 11th in India
    expect(on("2026-12-11", "AV-KURTA-RED")).toMatchObject({ orders: 1, units: 1, revenue: 1000 });
    // cancelled dropped, pending valued at listing price
    expect(on("2026-12-11", "AV-KURTA-BLU")).toMatchObject({ orders: 1, units: 1, revenue: 1000 });
    expect(sum(sales, (s) => s.sessions)).toBe(400);
    const products = await c.getProducts();
    expect(products.find((p) => p.sku === "AV-KURTA-RED")).toMatchObject({ stock: 5, price: 1000 });
  });

  it("needs a period for the Child Item report on its own", async () => {
    await expect(new AmazonReportsConnector(source([FILES.child])).getSales(RANGE)).rejects.toThrow(/date range/);
    const withMeta: ReportSource & { listWithMeta: (k: string) => Promise<(ReportFile & { meta: { from: string; to: string } })[]> } = {
      list: async () => [],
      listWithMeta: async (kind) => (kind === "amazon_business_asin" ? [{ name: "c.csv", kind, content: load(FILES.child), meta: { from: "2026-12-01", to: "2026-12-10" } }] : []),
    };
    const sales = await new AmazonReportsConnector(withMeta).getSales(RANGE);
    expect(sum(sales, (s) => s.revenue)).toBe(40000);
    expect(sum(sales, (s) => s.units)).toBe(40);
    expect(new Set(sales.map((s) => s.date)).size).toBe(10);
  });

  it("turns ads reports into campaigns, keywords and search-term rows mapped to SKUs", async () => {
    const c = new AmazonReportsConnector(source([FILES.terms, FILES.products, FILES.campaigns]));
    const { campaigns, keywords } = await c.getCampaigns();
    expect(campaigns.map((x) => x.name).sort()).toEqual(["SP - Kurta - Auto", "SP - Kurta - Exact"]);
    expect(campaigns.find((x) => x.name === "SP - Kurta - Exact")).toMatchObject({ state: "paused", dailyBudget: 300, skus: ["AV-KURTA-BLU"] });
    expect(keywords.find((k) => k.matchType === "exact")).toMatchObject({ text: "blue kurta" });
    expect(keywords.find((k) => k.matchType === "auto")).toMatchObject({ text: "(auto targeting)" });
    const ads = await c.getAdPerformance(RANGE);
    expect(ads).toHaveLength(4);
    expect(sum(ads, (a) => a.spend)).toBe(475);
    expect(sum(ads, (a) => a.adSales)).toBe(5000);
    expect(sum(ads, (a) => a.adOrders)).toBe(5);
    expect(ads.every((a) => a.sku === "AV-KURTA-BLU")).toBe(true);
    expect(ads.find((a) => a.searchTerm === "cotton kurta for women")).toMatchObject({ date: "2026-12-10", clicks: 30, impressions: 1200 });
    const applied = await c.applyActions([{ ruleId: "r", marketplace: "amazon", entityType: "keyword", entityId: "k", entityName: "k", action: "set_bid", from: 1, to: 2, reason: "" }]);
    expect(applied[0].status).toBe("simulated");
  });

  it("falls back to the campaign report, spreading summary rows over their days", async () => {
    const ads = await new AmazonReportsConnector(source([FILES.campaigns])).getAdPerformance(RANGE);
    expect(new Set(ads.map((a) => a.date))).toEqual(new Set(["2026-12-10", "2026-12-11", "2026-12-12"]));
    expect(sum(ads, (a) => a.spend)).toBe(475);
    expect(sum(ads, (a) => a.clicks)).toBe(68);
    expect(sum(ads, (a) => a.adOrders)).toBe(5);
  });
});

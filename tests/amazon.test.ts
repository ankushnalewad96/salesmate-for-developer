import { describe, expect, it } from "vitest";
import { AmazonConnector } from "@/lib/connectors/amazon";
import type { AmazonCredentials } from "@/lib/connectors/amazon/config";
import type { ProposedAction } from "@/lib/types";
import { fakeFetch, gz, json, noSleep } from "./fake-fetch";

const creds: AmazonCredentials = {
  spClientId: "sp-id", spClientSecret: "sp-secret", spRefreshToken: "sp-rt", sellerId: "S1", region: "eu", marketplaceId: "A21TJRUUN4KGV",
  adsClientId: "ads-id", adsClientSecret: "ads-secret", adsRefreshToken: "ads-rt", adsProfileId: "123",
};

const LISTINGS = "item-name\tseller-sku\tprice\tquantity\tasin1\tfulfillment-channel\tstatus\nSteel Bottle\tBTL-1\t799.00\t\tB0TEST1\tAMAZON_IN\tActive\nYoga Mat\tYGM-1\t1199\t25\tB0TEST2\tDEFAULT\tActive\n";
const ORDERS = [
  "amazon-order-id\tpurchase-date\torder-status\tsku\tasin\titem-status\tquantity\tcurrency\titem-price",
  "403-1\t2026-12-01T05:00:00+00:00\tShipped\tBTL-1\tB0TEST1\tShipped\t2\tINR\t1598.00",
  "403-2\t2026-12-01T19:00:00+00:00\tShipped\tBTL-1\tB0TEST1\tShipped\t1\tINR\t799.00", // IST 2 Dec 00:30
  "403-3\t2026-12-01T06:00:00+00:00\tPending\tYGM-1\tB0TEST2\tUnshipped\t1\t\t", // no price yet
  "403-4\t2026-12-01T07:00:00+00:00\tCancelled\tYGM-1\tB0TEST2\tCancelled\t1\tINR\t1199",
].join("\n");
const RETURNS = "return-date\torder-id\tsku\tquantity\n2026-12-02T10:00:00+00:00\t403-1\tBTL-1\t1\n";
const TRAFFIC = JSON.stringify({ salesAndTrafficByAsin: [{ sku: "BTL-1", trafficByAsin: { sessions: 30, buyBoxPercentage: 92.5 } }, { sku: "YGM-1", trafficByAsin: { sessions: 10, buyBoxPercentage: 100 } }] });
const SEARCH_TERMS = JSON.stringify([
  { date: "2026-12-01", campaignId: 11, adGroupId: 21, keywordId: 31, keyword: "steel bottle", matchType: "EXACT", searchTerm: "steel bottle", impressions: 1000, clicks: 20, cost: 200, sales7d: 1598, purchases7d: 2 },
  { date: "2026-12-01", campaignId: 12, adGroupId: 22, keywordId: 99, searchTerm: "bottle 1l", impressions: 500, clicks: 5, cost: 50, sales7d: 0, purchases7d: 0 },
]);

function setup() {
  const reportTypes: Record<string, string> = {};
  let rid = 0;
  const f = fakeFetch([
    ["POST api.amazon.com/auth/o2/token", (_u, i) => ({ access_token: `tok-${i.json.client_id}`, expires_in: 3600 })],
    ["POST sellingpartnerapi-eu.amazon.com/reports/2021-06-30/reports", (_u, i) => { const id = `r${++rid}`; reportTypes[id] = i.json.reportType; return { reportId: id }; }],
    ["GET sellingpartnerapi-eu.amazon.com/reports/2021-06-30/reports/.*", (u) => ({ processingStatus: "DONE", reportDocumentId: `doc-${u.pathname.split("/").pop()}` })],
    ["GET sellingpartnerapi-eu.amazon.com/reports/2021-06-30/documents/.*", (u) => ({ url: `https://s3.test/${u.pathname.split("/").pop()}`, compressionAlgorithm: "GZIP" })],
    ["GET s3.test/ads-report", () => gz(SEARCH_TERMS)],
    ["GET s3.test/.*", (u) => {
      const type = reportTypes[u.pathname.split("doc-")[1]];
      return gz({ GET_MERCHANT_LISTINGS_ALL_DATA: LISTINGS, GET_FLAT_FILE_ALL_ORDERS_DATA_BY_ORDER_DATE_GENERAL: ORDERS, GET_FBA_FULFILLMENT_CUSTOMER_RETURNS_DATA: RETURNS, GET_SALES_AND_TRAFFIC_REPORT: TRAFFIC }[type] ?? "");
    }],
    ["GET sellingpartnerapi-eu.amazon.com/fba/inventory/v1/summaries", () => ({ payload: { inventorySummaries: [{ asin: "B0TEST1", sellerSku: "BTL-1", productName: "Steel Bottle", inventoryDetails: { fulfillableQuantity: 40, inboundShippedQuantity: 100 } }] } })],
    ["POST sellingpartnerapi-eu.amazon.com/products/fees/v0/listings/.*/feesEstimate", (u) => ({
      payload: { FeesEstimateResult: { Status: "Success", FeesEstimate: { FeeDetailList: [{ FeeType: "ReferralFee", FinalFee: { Amount: u.pathname.includes("BTL") ? 79.9 : 120 } }, { FeeType: "FBAFees", FinalFee: { Amount: 55 } }] } } },
    })],
    ["GET sellingpartnerapi-eu.amazon.com/catalog/2022-04-01/items/.*", () => ({ salesRanks: [{ marketplaceId: "A21TJRUUN4KGV", classificationRanks: [{ rank: 120 }], displayGroupRanks: [{ rank: 4000 }] }] })],
    ["POST advertising-api-eu.amazon.com/sp/campaigns/list", () => ({ campaigns: [
      { campaignId: 11, name: "Bottle Manual", state: "ENABLED", targetingType: "MANUAL", budget: { budget: 500, budgetType: "DAILY" } },
      { campaignId: 12, name: "Bottle Auto", state: "ENABLED", targetingType: "AUTO", budget: { budget: 300, budgetType: "DAILY" } },
    ] })],
    ["POST advertising-api-eu.amazon.com/sp/adGroups/list", () => ({ adGroups: [{ adGroupId: 21, campaignId: 11, name: "ag", state: "ENABLED", defaultBid: 8 }, { adGroupId: 22, campaignId: 12, name: "auto", state: "ENABLED", defaultBid: 6 }] })],
    ["POST advertising-api-eu.amazon.com/sp/keywords/list", () => ({ keywords: [{ keywordId: 31, campaignId: 11, adGroupId: 21, keywordText: "steel bottle", matchType: "EXACT", state: "ENABLED", bid: 12 }] })],
    ["POST advertising-api-eu.amazon.com/sp/productAds/list", () => ({ productAds: [{ adId: 1, campaignId: 11, adGroupId: 21, sku: "BTL-1", state: "ENABLED" }, { adId: 2, campaignId: 12, adGroupId: 22, sku: "BTL-1", state: "ENABLED" }] })],
    ["POST advertising-api-eu.amazon.com/reporting/reports", () => ({ reportId: "ads-1" })],
    ["GET advertising-api-eu.amazon.com/reporting/reports/ads-1", () => ({ status: "COMPLETED", url: "https://s3.test/ads-report" })],
    ["PUT advertising-api-eu.amazon.com/sp/keywords", (_u, i) => ({ keywords: { success: i.json.keywords.map((_: unknown, index: number) => ({ index })), error: [] } })],
    ["PUT advertising-api-eu.amazon.com/sp/adGroups", () => ({ adGroups: { success: [], error: [{ index: 0, errors: [{ errorType: "bidTooLow" }] }] } })],
    ["PUT advertising-api-eu.amazon.com/sp/campaigns", (_u, i) => ({ campaigns: { success: i.json.campaigns.map((_: unknown, index: number) => ({ index })), error: [] } })],
    ["POST advertising-api-eu.amazon.com/sp/campaignNegativeKeywords", () => ({ campaignNegativeKeywords: { success: [{ index: 0 }], error: [] } })],
    ["POST advertising-api-eu.amazon.com/sp/keywords", () => ({ keywords: { success: [{ index: 0 }], error: [] } })],
  ]);
  // Fake "today" is irrelevant: ranges are passed explicitly.
  const c = new AmazonConnector(creds, { http: { fetchImpl: f.fetch, sleep: noSleep }, pollIntervalMs: 0 });
  return { c, calls: f.calls };
}

describe("Amazon connector (mocked SP-API + Ads API)", () => {
  it("builds products from listings, FBA inventory, fees, traffic and rank", async () => {
    const { c, calls } = setup();
    const products = await c.getProducts();
    const btl = products.find((p) => p.sku === "BTL-1")!;
    expect(btl).toMatchObject({ listingId: "B0TEST1", price: 799, stock: 40, inboundStock: 100, buyBoxPct: 0.925, rank: 120, fulfilmentFee: 55 });
    expect(btl.referralFeePct).toBeCloseTo(0.1);
    expect(products.find((p) => p.sku === "YGM-1")!.stock).toBe(25); // FBM uses listing quantity
    // SP-API calls carry the LWA token, not SigV4
    const sp = calls.find((x) => x.url.host.startsWith("sellingpartnerapi"))!;
    expect(sp.headers["x-amz-access-token"]).toBe("tok-sp-id");
  });

  it("aggregates orders by IST day, skips cancellations, values pending items at list price", async () => {
    const { c } = setup();
    const sales = await c.getSales({ from: "2026-12-01", to: "2026-12-02" });
    const get = (d: string, s: string) => sales.find((x) => x.date === d && x.sku === s);
    expect(get("2026-12-01", "BTL-1")).toMatchObject({ orders: 1, units: 2, revenue: 1598, returns: 0 });
    expect(get("2026-12-02", "BTL-1")).toMatchObject({ orders: 1, units: 1, revenue: 799, returns: 1 });
    expect(get("2026-12-01", "YGM-1")).toMatchObject({ units: 1, revenue: 1199 });
    // 30 sessions spread 2:1 by units
    expect(get("2026-12-01", "BTL-1")!.sessions).toBe(20);
  });

  it("maps campaigns, keywords (incl. auto ad groups) and search-term rows", async () => {
    const { c, calls } = setup();
    const { campaigns, keywords } = await c.getCampaigns();
    expect(campaigns.map((x) => [x.id, x.dailyBudget, x.skus])).toEqual([["11", 500, ["BTL-1"]], ["12", 300, ["BTL-1"]]]);
    expect(keywords.find((k) => k.id === "adgroup:22")).toMatchObject({ matchType: "auto", bid: 6 });
    const end = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const ads = await c.getAdPerformance({ from: end, to: end });
    expect(ads[0]).toMatchObject({ keywordId: "31", sku: "BTL-1", spend: 200, adSales: 1598, adOrders: 2 });
    expect(ads[1]).toMatchObject({ keywordId: "adgroup:22", searchTerm: "bottle 1l" });
    const rep = calls.find((x) => x.url.pathname === "/reporting/reports")!;
    expect(rep.body.configuration).toMatchObject({ reportTypeId: "spSearchTerm", timeUnit: "DAILY", groupBy: ["searchTerm"] });
    expect(rep.headers["amazon-advertising-api-scope"]).toBe("123");
  });

  it("applies bid, budget, pause, negative and harvest actions and reports per-item status", async () => {
    const { c, calls } = setup();
    const base = { ruleId: "r", marketplace: "amazon" as const, reason: "" };
    const actions: ProposedAction[] = [
      { ...base, entityType: "keyword", entityId: "31", entityName: "steel bottle", action: "set_bid", from: 12, to: 10 },
      { ...base, entityType: "keyword", entityId: "adgroup:22", entityName: "(auto)", action: "set_bid", from: 6, to: 0.5 },
      { ...base, entityType: "campaign", entityId: "11", entityName: "Bottle Manual", action: "set_budget", from: 500, to: 600 },
      { ...base, entityType: "negative_keyword", entityId: "12:bottle 1l", entityName: "x", action: "add_negative", from: null, to: "negative exact" },
      { ...base, entityType: "new_keyword", entityId: "amazon:insulated bottle", entityName: "insulated bottle", sku: "BTL-1", action: "create_keyword", from: null, to: 9 },
    ];
    const res = await c.applyActions(actions);
    expect(res.map((r) => [r.action, r.status])).toEqual([
      ["set_bid", "applied"],
      ["set_bid", "failed"],
      ["set_budget", "applied"],
      ["add_negative", "applied"],
      ["create_keyword", "applied"],
    ]);
    expect(calls.find((x) => x.method === "PUT" && x.url.pathname === "/sp/keywords")!.body).toEqual({ keywords: [{ keywordId: "31", bid: 10 }] });
    expect(calls.find((x) => x.url.pathname === "/sp/campaignNegativeKeywords")!.body.campaignNegativeKeywords[0]).toMatchObject({ campaignId: "12", keywordText: "bottle 1l", matchType: "NEGATIVE_EXACT" });
    expect(calls.find((x) => x.method === "POST" && x.url.pathname === "/sp/keywords")!.body.keywords[0]).toMatchObject({ campaignId: "11", adGroupId: "21", keywordText: "insulated bottle", matchType: "EXACT", bid: 9 });
  });

  it("works without Ads credentials (sales only)", async () => {
    const c = new AmazonConnector({ ...creds, adsClientId: undefined }, { http: { fetchImpl: async () => new Response("", { status: 500 }) } });
    expect(c.capabilities.ads).toBe(false);
    expect(await c.getCampaigns()).toEqual({ campaigns: [], keywords: [] });
  });
});

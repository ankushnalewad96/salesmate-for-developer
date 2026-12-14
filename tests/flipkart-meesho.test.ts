import { describe, expect, it } from "vitest";
import { FlipkartConnector } from "@/lib/connectors/flipkart";
import { parseFlipkartAdsReport } from "@/lib/connectors/flipkart/ads-report";
import { MeeshoConnector, parseMeeshoOrders } from "@/lib/connectors/meesho";
import { connectorFromEnv, missingEnv } from "@/lib/connectors/registry";
import type { ReportSource } from "@/lib/connectors/report-source";
import { fakeFetch, noSleep } from "./fake-fetch";

const files = (m: Record<string, string[]>): ReportSource => ({ list: async (kind) => (m[kind] ?? []).map((content, i) => ({ name: `${kind}-${i}.csv`, kind, content })) });

describe("Flipkart", () => {
  it("pages through shipments, aggregates order items and reads listing stock", async () => {
    const item = (id: string, date: string, sku: string, qty: number, price: number, status = "DELIVERED") => ({ orderItemId: id, orderId: `O${id}`, orderDate: date, status, sku, quantity: qty, priceComponents: { sellingPrice: price } });
    const f = fakeFetch([
      ["GET api.flipkart.net/oauth-service/oauth/token", () => ({ access_token: "fk-token", expires_in: 3600 })],
      ["POST api.flipkart.net/sellers/v3/shipments/filter/", (_u, i) =>
        i.json.filter.type === "postDispatch"
          ? { shipments: [{ shipmentId: "s1", orderItems: [item("1", "2026-12-01T10:00:00+05:30", "BTL-1", 2, 1550), item("2", "2026-12-01T11:00:00+05:30", "BTL-1", 1, 775, "RETURNED")] }], hasMore: true, nextPageUrl: "/v3/shipments/filter/?page=2" }
          : { shipments: [{ shipmentId: "s3", orderItems: [item("4", "2026-12-02T09:00:00+05:30", "LBX-1", 1, 500, "APPROVED"), item("5", "2026-12-02T09:00:00+05:30", "LBX-1", 1, 500, "CANCELLED")] }], hasMore: false }],
      ["GET api.flipkart.net/sellers/v3/shipments/filter/", () => ({ shipments: [{ shipmentId: "s2", orderItems: [item("3", "2026-12-02T08:00:00+05:30", "BTL-1", 1, 775)] }], hasMore: false })],
      ["GET api.flipkart.net/sellers/listings/v3/.*", () => ({ available: { "BTL-1": { product_id: "FSN1", price: { selling_price: 775 }, locations: [{ id: "L1", inventory: 30 }, { id: "L2", inventory: 5 }] } } })],
    ]);
    const c = new FlipkartConnector({ appId: "a", appSecret: "b" }, files({}), { fetchImpl: f.fetch, sleep: noSleep });
    const sales = await c.getSales({ from: "2026-12-01", to: "2026-12-02" });
    expect(sales.find((s) => s.date === "2026-12-01")).toMatchObject({ sku: "BTL-1", orders: 2, units: 3, revenue: 2325, returns: 1 });
    expect(sales.find((s) => s.date === "2026-12-02" && s.sku === "LBX-1")).toMatchObject({ units: 1 }); // cancelled one dropped
    expect(f.calls[0].headers.authorization).toBe(`Basic ${Buffer.from("a:b").toString("base64")}`);
    expect(f.calls.find((x) => x.url.pathname.includes("shipments"))!.headers.authorization).toBe("Bearer fk-token");
    const products = await c.getProducts();
    expect(products.find((p) => p.sku === "BTL-1")).toMatchObject({ listingId: "FSN1", price: 775, stock: 35 });
  });

  it("parses Flipkart Ads report exports with direct + indirect conversions", () => {
    const csv = 'Date,Campaign ID,Campaign Name,Query,FSN ID,Views,Clicks,Ad Spend,Direct Units Sold,Indirect Units Sold,Direct Revenue,Indirect Revenue\n01-12-2026,C1,Bottles PLA,steel bottle,FSN1,1000,20,"300.50",2,1,1550,775\n';
    const { campaigns, ads } = parseFlipkartAdsReport(csv);
    expect(campaigns[0]).toMatchObject({ id: "C1", name: "Bottles PLA", skus: ["FSN1"] });
    expect(ads[0]).toMatchObject({ date: "2026-12-01", searchTerm: "steel bottle", impressions: 1000, clicks: 20, spend: 300.5, adOrders: 3, adSales: 2325 });
  });

  it("returns bid changes as a manual checklist", async () => {
    const c = new FlipkartConnector({ appId: "a", appSecret: "b" });
    const [r] = await c.applyActions([{ ruleId: "r", marketplace: "flipkart", entityType: "keyword", entityId: "k", entityName: "k", action: "set_bid", from: 1, to: 2, reason: "" }]);
    expect(r.status).toBe("simulated");
  });
});

describe("Meesho", () => {
  const orders = 'Reason for Credit Entry,Sub Order No,Order Date,Product Name,SKU,Quantity,Supplier Discounted Price (Incl GST and Commision)\nDELIVERED,S1,2026-12-01,Kurta,KRT-1,2,450\nCANCELLED,S2,2026-12-01,Kurta,KRT-1,1,450\nRTO_COMPLETE,S3,2026-12-02,Kurta,KRT-1,1,450\n';
  it("parses orders, skips cancellations, counts RTO as returns", () => {
    const rows = parseMeeshoOrders(orders);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ units: 2, revenue: 900, returns: 0 });
    expect(rows[1]).toMatchObject({ returns: 1 });
  });
  it("builds products from inventory export, deduplicates sub-orders across files", async () => {
    const c = new MeeshoConnector(files({ meesho_orders: [orders, orders], meesho_inventory: ["SKU,Product Name,Current Stock,Catalog ID\nKRT-1,Cotton Kurta,42,CAT9\n"] }));
    const sales = await c.getSales({ from: "2026-12-01", to: "2026-12-02" });
    expect(sales.reduce((s, r) => s + r.units, 0)).toBe(3);
    const [p] = await c.getProducts();
    expect(p).toMatchObject({ sku: "KRT-1", title: "Cotton Kurta", stock: 42, listingId: "CAT9", referralFeePct: 0 });
  });
});

describe("registry", () => {
  it("falls back to sample data until required env vars are set", () => {
    expect(connectorFromEnv("amazon", {}).mode()).toBe("sample");
    expect(missingEnv("flipkart", { FLIPKART_APP_ID: "x" })).toEqual(["FLIPKART_APP_SECRET"]);
    const live = connectorFromEnv("amazon", { AMAZON_SP_CLIENT_ID: "a", AMAZON_SP_CLIENT_SECRET: "b", AMAZON_SP_REFRESH_TOKEN: "c", AMAZON_SELLER_ID: "d" });
    expect(live.mode()).toBe("live");
    expect(live.capabilities.ads).toBe(false);
  });
});

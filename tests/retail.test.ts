import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parseScp, parseSqp, stripPreamble } from "@/lib/connectors/amazon/brand-analytics";
import { detectAmazonReport } from "@/lib/connectors/amazon/reports";
import { getDb, type DB } from "@/lib/db";
import { loadDataset } from "@/lib/data";
import { lastNDays } from "@/lib/dates";
import { explorerRows, forProduct, inventoryPlan, movers, retailTrend, scpReport, sqpFunnel, sqpReport } from "@/lib/retail";
import { signUp } from "@/lib/services/accounts";
import { scpView, sqpView } from "@/lib/services/brand-analytics";
import { addReportFile, listStores, saveCredentials } from "@/lib/services/stores";
import type { Dataset, Product } from "@/lib/types";

const dir = path.join(import.meta.dirname, "fixtures", "amazon-ba");
const load = (n: string) => readFileSync(path.join(dir, n), "utf8");
const SQP1 = "US_Search_Query_Performance_Brand_View_Simple_Week_2026_12_05.csv";
const SQP2 = "US_Search_Query_Performance_Brand_View_Simple_Week_2026_12_12.csv";
const SCP = "US_Search_Catalog_Performance_Simple_Week_2026_12_12.csv";

describe("brand analytics parsing", () => {
  it("reads the preamble period and scope, plain or quoted", () => {
    expect(stripPreamble(load(SQP1)).meta).toEqual({ scope: "Brand: Aviya", period: "Weekly", from: "2026-11-29", to: "2026-12-05" });
    const quoted = `"Brand=[""Aviya""]","Reporting Range=[""Monthly""]","Select month=[""November | 2026""]"\n"Search Query","Impressions: Total Count"\n"x","1"\n`;
    expect(stripPreamble(quoted).meta).toMatchObject({ from: "2026-11-01", to: "2026-11-30", period: "Monthly" });
    expect(stripPreamble("a,b\n1,2\n").meta).toEqual({});
  });

  it("detects SQP and SCP files", () => {
    expect(detectAmazonReport(load(SQP1))).toBe("amazon_sqp");
    expect(detectAmazonReport(load(SCP))).toBe("amazon_scp");
  });

  it("parses SQP funnel counts and flags opportunities", () => {
    const rows = parseSqp(load(SQP2));
    expect(rows).toHaveLength(5);
    expect(rows[0]).toMatchObject({ query: "kurta for women", volume: 55000, impressions: { total: 950000, brand: 66000 }, purchases: { total: 3100, brand: 190 } });
    const report = sqpReport(rows, parseSqp(load(SQP1)));
    const by = new Map(report.map((r) => [r.query, r]));
    expect(by.get("blue kurta")!.signal).toBe("Winning");
    expect(by.get("kurta set")!.signal).toBe("Visibility gap");
    expect(by.get("red kurta")!.signal).toBe("Click gap");
    expect(by.get("blue kurta")!.prevPurchaseShare).toBeCloseTo(110 / 400);
    const funnel = sqpFunnel(rows);
    expect(funnel.map((f) => f.stage)).toEqual(["Impressions", "Clicks", "Cart adds", "Purchases"]);
    expect(funnel[3].brand).toBe(190 + 150 + 10 + 9 + 1);
  });

  it("parses SCP per ASIN with Indian number formats", () => {
    const rows = parseScp(load(SCP));
    expect(rows[0]).toMatchObject({ asin: "B0CHILD001", impressions: 70000, clicks: 3600, cartAdds: 700, purchases: 210, sales: 125790 });
    const products = [{ marketplace: "amazon", sku: "AV-KURTA-BLU", listingId: "B0CHILD001", title: "Blue" } as Product];
    const r = scpReport(rows, null, products)[0];
    expect(r.sku).toBe("AV-KURTA-BLU");
    expect(r.cvr).toBeCloseTo(210 / 3600);
  });
});

describe("retail builders", () => {
  let d: Dataset;
  beforeAll(async () => {
    d = await loadDataset(lastNDays(28));
  });

  it("retail trend sums back to the period totals", () => {
    const weeks = retailTrend(d, "W");
    const total = d.sales.reduce((a, s) => a + s.revenue, 0);
    expect(weeks.reduce((a, w) => a + w.revenue, 0)).toBeCloseTo(total, 2);
  });

  it("explorer rows carry the previous period and movers split gains from drops", async () => {
    const prev = await loadDataset({ from: lastNDays(56).from, to: lastNDays(28).from });
    const rows = explorerRows(d, prev);
    expect(rows.length).toBe(d.products.length);
    expect(rows.every((r) => r.prev)).toBe(true);
    const m = movers(rows);
    expect(m.up.every((r) => r.change > 0) && m.down.every((r) => r.change < 0)).toBe(true);
  });

  it("inventory plan: status, reorder quantity and stock-out date", () => {
    const p = d.products[0];
    const one = forProduct(d, `${p.marketplace}|${p.sku}`);
    const units = one.sales.reduce((a, s) => a + s.units, 0);
    const rate = units / 28;
    const out = inventoryPlan({ ...one, products: [{ ...p, stock: 0, inboundStock: 0 }] })[0];
    expect(out.status).toBe(rate > 0 ? "out" : "no-sales");
    if (rate > 0) expect(out.reorderQty).toBe(Math.ceil(rate * 44));
    const plenty = inventoryPlan({ ...one, products: [{ ...p, stock: Math.ceil(rate * 1000) + 1, inboundStock: 0 }] })[0];
    expect(plenty.status).toBe(rate > 0 ? "overstock" : "no-sales");
    expect(plenty.reorderQty).toBe(0);
  });
});

describe("brand analytics uploads", () => {
  let db: DB;
  beforeAll(async () => {
    db = await getDb();
  });

  it("stores each week once, picks the latest and compares with the week before", async () => {
    const { workspace } = await signUp(db, { email: "sqp@example.com", password: "password123" });
    const amz = (await listStores(db, workspace.id)).find((s) => s.marketplace === "amazon")!;
    expect(await addReportFile(db, workspace.id, amz.id, "auto", SQP1, load(SQP1), { from: "2026-01-01", to: "2026-01-31" })).toBe("amazon_sqp");
    await addReportFile(db, workspace.id, amz.id, "auto", SQP2, load(SQP2));
    await addReportFile(db, workspace.id, amz.id, "auto", SQP2, load(SQP2)); // re-upload of the same week
    const v = await sqpView(db, workspace.id);
    expect(v.periods.map((p) => p.id)).toEqual(["2026-12-06_2026-12-12", "2026-11-29_2026-12-05"]);
    expect(v.period?.id).toBe("2026-12-06_2026-12-12");
    expect(v.previous?.id).toBe("2026-11-29_2026-12-05");
    expect(v.rows).toHaveLength(5);
    const older = await sqpView(db, workspace.id, "2026-11-29_2026-12-05");
    expect(older.previous).toBeNull();
  });

  it("accepts Brand Analytics files on an API-connected Amazon store, but nothing else", async () => {
    const { workspace } = await signUp(db, { email: "scpapi@example.com", password: "password123" });
    const amz = (await listStores(db, workspace.id)).find((s) => s.marketplace === "amazon")!;
    await saveCredentials(db, workspace.id, amz.id, { spClientId: "a", spClientSecret: "b", spRefreshToken: "c", sellerId: "d" });
    expect(await addReportFile(db, workspace.id, amz.id, "auto", SCP, load(SCP))).toBe("amazon_scp");
    expect((await scpView(db, workspace.id)).rows).toHaveLength(2);
    await expect(addReportFile(db, workspace.id, amz.id, "auto", "BusinessReport.csv", `"Date","Ordered Product Sales"\n"01/12/2026","₹1"\n`)).rejects.toThrow(/API/);
  });
});

describe("demo Brand Analytics", () => {
  it("gives a new demo workspace four weeks of SQP and SCP data with every signal", async () => {
    const { createGuest } = await import("@/lib/services/accounts");
    const db = await getDb();
    const { workspace } = await createGuest(db);
    const sqp = await sqpView(db, workspace.id);
    const scp = await scpView(db, workspace.id);
    expect(sqp.periods).toHaveLength(4);
    expect(sqp.previous).not.toBeNull();
    expect(sqp.rows.length).toBe(24);
    expect(scp.rows.length).toBe(8);
    const signals = new Set(sqpReport(sqp.rows, sqp.prevRows).map((r) => r.signal));
    expect(signals.size).toBeGreaterThanOrEqual(3);
  });
});

import { beforeAll, describe, expect, it } from "vitest";
import { getDb, type DB } from "@/lib/db";
import { decryptJson, encryptJson, hashPassword, verifyPassword } from "@/lib/crypto";
import { lastNDays } from "@/lib/dates";
import { computeKpis } from "@/lib/kpi";
import { loadDataset } from "@/lib/data";
import { AuthError, createSession, deleteSession, requireMembership, signIn, signUp, userForSession, workspacesFor } from "@/lib/services/accounts";
import { applyRule } from "@/lib/services/automation";
import { loadWorkspaceDataset, saveProductCosts } from "@/lib/services/dataset";
import { listRules, recentActions, updateRule } from "@/lib/services/rules";
import { runScheduledTick } from "@/lib/services/scheduler";
import { addReportFile, connectorForStore, listStores, saveCredentials } from "@/lib/services/stores";
import { syncStore, syncWorkspace } from "@/lib/services/sync";
import { stores } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { DEFAULT_RULES } from "@/lib/rules";

let db: DB;
/** Tests that need data use the sample connector, as demo workspaces do. */
const useSample = (workspaceId: string) => db.update(stores).set({ source: "sample" }).where(eq(stores.workspaceId, workspaceId));
beforeAll(async () => {
  db = await getDb();
});

describe("crypto", () => {
  it("hashes and verifies passwords", async () => {
    const h = await hashPassword("correct horse");
    expect(await verifyPassword("correct horse", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
  });
  it("encrypts credentials with authentication", () => {
    const enc = encryptJson({ secret: "s3cr3t" });
    expect(enc).not.toContain("s3cr3t");
    expect(decryptJson(enc)).toEqual({ secret: "s3cr3t" });
    const tampered = enc.slice(0, -4) + (enc.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect(() => decryptJson(tampered)).toThrow();
  });
});

describe("accounts and sessions", () => {
  it("signs up with an empty workspace: 3 unconnected stores, no data, default rules", async () => {
    const { user, workspace } = await signUp(db, { email: "Seller@Example.com", password: "password123", name: "A" });
    expect(user.email).toBe("seller@example.com");
    expect((await listStores(db, workspace.id)).map((s) => [s.marketplace, s.source])).toEqual([["amazon", "none"], ["flipkart", "none"], ["meesho", "none"]]);
    expect(await syncWorkspace(db, workspace.id)).toEqual([]);
    const d = await loadWorkspaceDataset(db, workspace.id, lastNDays(90));
    expect([d.products.length, d.sales.length, d.ads.length, d.campaigns.length]).toEqual([0, 0, 0, 0]);
    expect(await listRules(db, workspace.id)).toHaveLength(DEFAULT_RULES.length);
    await expect(signUp(db, { email: "seller@example.com", password: "password123" })).rejects.toThrow(AuthError);
  });
  it("signs in, creates and revokes sessions", async () => {
    const user = await signIn(db, "seller@example.com", "password123");
    await expect(signIn(db, "seller@example.com", "nope")).rejects.toThrow("Wrong email or password");
    const { token } = await createSession(db, user.id);
    expect((await userForSession(db, token))?.email).toBe("seller@example.com");
    await deleteSession(db, token);
    expect(await userForSession(db, token)).toBeNull();
  });
});

describe("sync, isolation and automation", () => {
  it("syncs sample stores into the database and reads back the same KPIs", async () => {
    const { workspace } = await signUp(db, { email: "b@example.com", password: "password123" });
    await useSample(workspace.id);
    const results = await syncWorkspace(db, workspace.id);
    expect(results.every((r) => r.status === "ok")).toBe(true);
    const range = lastNDays(30);
    const fromDb = computeKpis(await loadWorkspaceDataset(db, workspace.id, range));
    const direct = computeKpis(await loadDataset(range));
    expect(fromDb.revenue).toBeCloseTo(direct.revenue, 2);
    expect(fromDb.spend).toBeCloseTo(direct.spend, 2);
    expect(fromDb.orders).toBe(direct.orders);
  });

  it("keeps each seller's data separate", async () => {
    const a = await signUp(db, { email: "iso-a@example.com", password: "password123" });
    const b = await signUp(db, { email: "iso-b@example.com", password: "password123" });
    await useSample(a.workspace.id);
    await syncWorkspace(db, a.workspace.id);
    const range = lastNDays(30);
    expect((await loadWorkspaceDataset(db, b.workspace.id, range)).sales).toHaveLength(0);
    expect((await loadWorkspaceDataset(db, a.workspace.id, range)).sales.length).toBeGreaterThan(0);
    await expect(requireMembership(db, b.user.id, a.workspace.id)).rejects.toThrow(AuthError);
    expect((await workspacesFor(db, b.user.id)).map((w) => w.id)).toEqual([b.workspace.id]);
    await useSample(b.workspace.id);
    // Costs saved in B's workspace never touch A's products
    await saveProductCosts(db, b.workspace.id, [{ marketplace: "amazon", sku: "BTL-1L", cogs: 1 }]);
    const aBottle = (await loadWorkspaceDataset(db, a.workspace.id, range)).products.find((p) => p.marketplace === "amazon" && p.sku === "BTL-1L");
    expect(aBottle?.cogs).toBe(260);
  });

  it("applies seller-entered costs to profit", async () => {
    const { workspace } = await signUp(db, { email: "cost@example.com", password: "password123" });
    await useSample(workspace.id);
    await syncWorkspace(db, workspace.id);
    const range = lastNDays(30);
    const before = computeKpis(await loadWorkspaceDataset(db, workspace.id, range, ["amazon"]));
    await saveProductCosts(db, workspace.id, [{ marketplace: "amazon", sku: "BTL-1L", cogs: 400 }]);
    const after = computeKpis(await loadWorkspaceDataset(db, workspace.id, range, ["amazon"]));
    expect(after.netProfit).toBeLessThan(before.netProfit);
  });

  it("edits rules, applies them and logs every action", async () => {
    const { workspace } = await signUp(db, { email: "rules@example.com", password: "password123" });
    await useSample(workspace.id);
    await syncWorkspace(db, workspace.id);
    const bids = (await listRules(db, workspace.id)).find((r) => r.type === "target_acos_bids")!;
    await updateRule(db, workspace.id, bids.id, { params: { targetAcos: 0.2, bogus: 5 } as Record<string, number> });
    const updated = (await listRules(db, workspace.id)).find((r) => r.id === bids.id)!;
    expect(updated.params).toMatchObject({ targetAcos: 0.2, minClicks: 15 });
    expect(updated.params).not.toHaveProperty("bogus");
    const results = await applyRule(db, workspace.id, bids.id);
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((r) => r.status === "simulated")).toBe(true);
    expect((await recentActions(db, workspace.id, 500)).length).toBe(results.length);
  });

  it("stores credentials encrypted, keeps secrets when left blank, and switches to live", async () => {
    const { workspace } = await signUp(db, { email: "creds@example.com", password: "password123" });
    const fk = (await listStores(db, workspace.id)).find((s) => s.marketplace === "flipkart")!;
    await expect(saveCredentials(db, workspace.id, fk.id, { appId: "id" })).rejects.toThrow("secret is required");
    await saveCredentials(db, workspace.id, fk.id, { appId: "id", appSecret: "top-secret" });
    await saveCredentials(db, workspace.id, fk.id, { appId: "id2", appSecret: "" });
    const [row] = await db.select().from(stores).where(eq(stores.id, fk.id));
    expect(row.source).toBe("live");
    expect(row.credentialsEnc).not.toContain("top-secret");
    expect(decryptJson(row.credentialsEnc!)).toEqual({ appId: "id2", appSecret: "top-secret" });
    expect(connectorForStore(db, row).mode()).toBe("live");
  });

  it("imports uploaded Meesho reports and records sync failures", async () => {
    const { workspace } = await signUp(db, { email: "meesho@example.com", password: "password123" });
    const ms = (await listStores(db, workspace.id)).find((s) => s.marketplace === "meesho")!;
    const today = new Date().toISOString().slice(0, 10);
    await addReportFile(db, workspace.id, ms.id, "meesho_orders", "orders.csv", `Reason for Credit Entry,Sub Order No,Order Date,SKU,Quantity,Supplier Discounted Price (Incl GST and Commision)\nDELIVERED,S1,${today},KRT-1,2,450\n`);
    const [live] = await db.select().from(stores).where(eq(stores.id, ms.id));
    expect(live.source).toBe("live");
    const r = await syncStore(db, live, { range: { from: today, to: today } });
    expect(r).toMatchObject({ status: "ok", counts: { salesRows: 1 } });

    const amz = (await listStores(db, workspace.id)).find((s) => s.marketplace === "amazon")!;
    await saveCredentials(db, workspace.id, amz.id, { spClientId: "x", spClientSecret: "y", spRefreshToken: "z", sellerId: "s" });
    // No network in tests: the sync should fail cleanly and surface the error.
    const [amzLive] = await db.select().from(stores).where(eq(stores.id, amz.id));
    const failed = await syncStore(db, { ...amzLive, credentialsEnc: encryptJson({ region: "invalid" }) });
    expect(failed.status).toBe("error");
    const d = await loadWorkspaceDataset(db, workspace.id, lastNDays(7));
    expect(d.errors[0]).toMatch(/Amazon.in sync failed/);
  });

  it("scheduled tick syncs stale stores and runs auto-apply rules", async () => {
    const { workspace } = await signUp(db, { email: "tick@example.com", password: "password123" });
    const stock = (await listRules(db, workspace.id)).find((r) => r.type === "inventory_guard")!;
    await updateRule(db, workspace.id, stock.id, { autoApply: true });
    await useSample(workspace.id);
    await db.update(stores).set({ lastSyncAt: new Date() }).where(eq(stores.workspaceId, workspace.id)); // pretend fresh
    await db.update(stores).set({ lastSyncAt: null }).where(eq(stores.workspaceId, workspace.id));
    const res = await runScheduledTick(db, { budgetMs: 120_000 });
    expect(res.synced).toBeGreaterThanOrEqual(3);
    const log = await recentActions(db, workspace.id);
    expect(log.some((l) => l.trigger === "scheduled" && l.ruleName === stock.name)).toBe(true);
  });
});

describe("demo accounts", () => {
  it("creates guests and deletes them after they expire", async () => {
    const { createGuest, deleteExpiredGuests } = await import("@/lib/services/accounts");
    const { users } = await import("@/lib/db/schema");
    const g = await createGuest(db);
    expect(g.user.email).toMatch(/@guest\.invalid$/);
    expect((await listStores(db, g.workspace.id)).every((s) => s.source === "sample")).toBe(true);
    const before = await deleteExpiredGuests(db, 1000);
    expect(before).toBe(0);
    await db.update(users).set({ createdAt: new Date(Date.now() - 2 * 86_400_000) }).where(eq(users.id, g.user.id));
    expect(await deleteExpiredGuests(db)).toBe(1);
    expect(await listStores(db, g.workspace.id)).toHaveLength(0);
  });
});

describe("disconnect", () => {
  it("deletes a store's credentials, uploads and synced data", async () => {
    const { disconnectStore } = await import("@/lib/services/stores");
    const { workspace } = await signUp(db, { email: "disc@example.com", password: "password123" });
    const ms = (await listStores(db, workspace.id)).find((s) => s.marketplace === "meesho")!;
    const day = lastNDays(1).to;
    await addReportFile(db, workspace.id, ms.id, "meesho_orders", "o.csv", `Order Date,SKU,Quantity,Price\n${day},K1,1,100\n`);
    await syncWorkspace(db, workspace.id);
    expect((await loadWorkspaceDataset(db, workspace.id, lastNDays(7))).sales.length).toBe(1);
    await disconnectStore(db, workspace.id, ms.id);
    expect((await loadWorkspaceDataset(db, workspace.id, lastNDays(7))).sales.length).toBe(0);
    expect((await listStores(db, workspace.id)).find((s) => s.id === ms.id)!.source).toBe("none");
  });
});

describe("amazon report uploads", () => {
  it("detects the report, switches the store to live and fills the dataset", async () => {
    const { workspace } = await signUp(db, { email: "amz@example.com", password: "password123" });
    const amz = (await listStores(db, workspace.id)).find((s) => s.marketplace === "amazon")!;
    const [d1, d2] = [lastNDays(2).from, lastNDays(2).to];
    const dmy = (iso: string) => iso.split("-").reverse().join("/");
    const byDate = `"Date","Ordered Product Sales","Units Ordered","Total Order Items","Sessions - Total","Units Refunded"\n"${dmy(d1)}","₹1,000.00","2","2","50","0"\n"${dmy(d2)}","₹4,430.58","7","7","120","1"\n`;
    expect(await addReportFile(db, workspace.id, amz.id, "auto", "BusinessReport.csv", byDate)).toBe("amazon_business_date");
    await expect(addReportFile(db, workspace.id, amz.id, "auto", "x.csv", "a,b\n1,2\n")).rejects.toThrow(/couldn't tell/);
    const store = (await listStores(db, workspace.id)).find((s) => s.id === amz.id)!;
    expect(store.source).toBe("live");
    const r = await syncStore(db, store, { range: lastNDays(30) });
    expect(r.status).toBe("ok");
    const ds = await loadWorkspaceDataset(db, workspace.id, lastNDays(7));
    expect(Math.round(ds.sales.reduce((a, s) => a + s.revenue, 0) * 100) / 100).toBe(5430.58);
    expect(ds.sales.reduce((a, s) => a + s.sessions, 0)).toBe(170);
  });

  it("refuses uploads on an Amazon store connected through the API", async () => {
    const { workspace } = await signUp(db, { email: "amzapi@example.com", password: "password123" });
    const amz = (await listStores(db, workspace.id)).find((s) => s.marketplace === "amazon")!;
    await saveCredentials(db, workspace.id, amz.id, { spClientId: "a", spClientSecret: "b", spRefreshToken: "c", sellerId: "d" });
    await expect(addReportFile(db, workspace.id, amz.id, "auto", "r.csv", "Date,Ordered Product Sales\n")).rejects.toThrow(/syncs through the API/);
  });
});

describe("tags", () => {
  it("adds and removes tags on campaigns and products", async () => {
    const { addTag, removeTag, tagsFor, tagsOf } = await import("@/lib/services/tags");
    const { workspace } = await signUp(db, { email: "tags@example.com", password: "password123" });
    await addTag(db, workspace.id, "product", ["SKU1", "SKU2"], "  Hero   SKUs ");
    await addTag(db, workspace.id, "product", ["SKU1"], "Hero SKUs"); // duplicate ignored
    await addTag(db, workspace.id, "campaign", ["c1"], "Diwali");
    let idx = await tagsFor(db, workspace.id);
    expect(idx.all).toEqual(["Diwali", "Hero SKUs"]);
    expect(tagsOf(idx, "product", "SKU2")).toEqual(["Hero SKUs"]);
    await removeTag(db, workspace.id, "product", ["SKU2"], "Hero SKUs");
    idx = await tagsFor(db, workspace.id);
    expect(tagsOf(idx, "product", "SKU2")).toEqual([]);
    await expect(addTag(db, workspace.id, "product", [], "x")).rejects.toThrow(/Tick/);
  });
});

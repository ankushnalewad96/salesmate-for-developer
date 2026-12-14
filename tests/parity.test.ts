import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { OPERATIONS, operationByName } from "@/lib/api/v1";
import { getDb, type DB } from "@/lib/db";
import { stores, subscriptions } from "@/lib/db/schema";
import { signUp } from "@/lib/services/accounts";
import { ApiAuthError, authenticateApiKey, createApiKey, listApiKeys, revokeApiKey } from "@/lib/services/api-keys";
import { ensureSubscription, entitlementsForOwner, switchToFree } from "@/lib/services/billing";
import { brandForWorkspace, saveBranding } from "@/lib/services/branding";
import { buildReport, parseRecipients, saveSchedule, sendDueReports, listSchedules } from "@/lib/services/email-reports";
import { cleanPath, cleanQuery, deleteView, listViews, saveView } from "@/lib/services/saved-views";
import { syncWorkspace } from "@/lib/services/sync";

let db: DB;
beforeAll(async () => {
  db = await getDb();
});
afterEach(() => {
  delete process.env.BILLING_ENABLED;
  delete process.env.RESEND_API_KEY;
});

let n = 0;
async function seller(sample = true) {
  const r = await signUp(db, { email: `parity${++n}-${Date.now()}@example.com`, password: "password123" });
  if (sample) {
    await db.update(stores).set({ source: "sample" }).where(eq(stores.workspaceId, r.workspace.id));
    await syncWorkspace(db, r.workspace.id);
  }
  return r;
}
const bearer = (s: string) => `Bearer ${s}`;

describe("public API keys", () => {
  it("creates, authenticates, enforces scope and revokes", async () => {
    const { user, workspace } = await seller(false);
    const { key, secret } = await createApiKey(db, workspace.id, user.id, "Looker", "read");
    expect(secret).toMatch(/^smk_/);
    expect(key.hash).not.toContain(secret);
    expect((await authenticateApiKey(db, bearer(secret))).workspace.id).toBe(workspace.id);
    await expect(authenticateApiKey(db, bearer(secret), "write")).rejects.toMatchObject({ status: 403 });
    await expect(authenticateApiKey(db, null)).rejects.toBeInstanceOf(ApiAuthError);
    await expect(authenticateApiKey(db, bearer("smk_wrong"))).rejects.toMatchObject({ status: 401 });
    await revokeApiKey(db, workspace.id, key.id);
    await expect(authenticateApiKey(db, bearer(secret))).rejects.toMatchObject({ status: 401 });
    expect((await listApiKeys(db, workspace.id))[0].revokedAt).not.toBeNull();
  });

  it("refuses keys on plans without API access", async () => {
    const { user, workspace } = await seller(false);
    const { secret } = await createApiKey(db, workspace.id, user.id, "x", "read");
    process.env.BILLING_ENABLED = "true";
    await ensureSubscription(db, user.id);
    await db.update(subscriptions).set({ plan: "starter", status: "active" }).where(eq(subscriptions.ownerId, user.id));
    await expect(authenticateApiKey(db, bearer(secret))).rejects.toMatchObject({ status: 402 });
  });

  it("serves every read operation from the same data as the app", async () => {
    const { workspace } = await seller();
    const ctx = { db, workspaceId: workspace.id };
    const kpis = (await operationByName("get_kpis")!.run(ctx, { days: "30" })) as { kpis: { revenue: number } };
    expect(kpis.kpis.revenue).toBeGreaterThan(0);
    const pairs = (await operationByName("list_pairs")!.run(ctx, { days: "90", verdict: "bad", limit: "5" })) as { pairs: { verdict: string }[] };
    expect(pairs.pairs.length).toBeLessThanOrEqual(5);
    expect(pairs.pairs.every((p) => p.verdict === "bad")).toBe(true);
    for (const op of OPERATIONS.filter((o) => o.scope === "read")) await expect(op.run(ctx, {})).resolves.toBeTruthy();
    await expect(operationByName("apply_rule")!.run(ctx, {})).rejects.toThrow("ruleId is required");
  });
});

describe("free plan", () => {
  it("moves an owner to Free with Free limits and no expiry", async () => {
    process.env.BILLING_ENABLED = "true";
    const { user } = await seller(false);
    await switchToFree(db, user.id);
    const ent = await entitlementsForOwner(db, user.id);
    expect([ent.planId, ent.active, ent.plan.stores, ent.plan.features.autoRules, ent.plan.features.api]).toEqual(["free", true, 1, false, false]);
    await expect(switchToFree(db, user.id)).rejects.toThrow("already on the Free plan");
    await db.update(subscriptions).set({ plan: "growth", status: "active", providerSubscriptionId: `sub_${n}` }).where(eq(subscriptions.ownerId, user.id));
    await expect(switchToFree(db, user.id)).rejects.toThrow("Cancel your paid subscription first");
  });
});

describe("white-label", () => {
  it("shows the agency's brand only on plans that include it", async () => {
    const { user, workspace } = await seller(false);
    await expect(saveBranding(db, user.id, { name: "Acme", logoUrl: "http://x" })).rejects.toThrow("https");
    await expect(saveBranding(db, user.id, { color: "red" })).rejects.toThrow("#rrggbb");
    await saveBranding(db, user.id, { name: "Acme Ads", color: "#0f766e" });
    expect(await brandForWorkspace(db, workspace.id)).toMatchObject({ name: "Acme Ads", color: "#0f766e", custom: true });
    process.env.BILLING_ENABLED = "true";
    await db.update(subscriptions).set({ plan: "growth", status: "active" }).where(eq(subscriptions.ownerId, user.id));
    expect((await brandForWorkspace(db, workspace.id)).custom).toBe(false);
  });
});

describe("email reports", () => {
  it("builds the report and sends due schedules once", async () => {
    const { user, workspace } = await seller();
    const r = await buildReport(db, workspace.id, "weekly");
    expect(r.subject).toContain("Weekly performance");
    expect(r.html).toContain("Revenue");
    expect(() => parseRecipients("a@b.co, nope")).toThrow("isn't a valid email");
    await saveSchedule(db, workspace.id, user.id, "weekly", "Owner@Brand.com; owner@brand.com, client@brand.com");
    expect((await listSchedules(db, workspace.id))[0].recipients).toEqual(["owner@brand.com", "client@brand.com"]);
    process.env.RESEND_API_KEY = "re_test";
    const sent: string[] = [];
    const fake = (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)).subject);
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const before = sent.length;
    await sendDueReports(db, { fetchImpl: fake });
    const mine = sent.slice(before).filter((s) => s === r.subject);
    expect(mine).toHaveLength(1);
    await sendDueReports(db, { fetchImpl: fake });
    expect(sent.filter((s) => s === r.subject)).toHaveLength(1);
  });
});

describe("saved views", () => {
  it("keeps only filter params and stays private to the person", async () => {
    expect(cleanQuery("?mp=amazon&days=7&page=3&utm=x")).toBe("mp=amazon&days=7");
    expect(cleanPath("//evil.com")).toBe("/");
    const a = await seller(false);
    await saveView(db, a.workspace.id, a.user.id, "Amazon 7d", "/campaigns", "mp=amazon&days=7");
    await saveView(db, a.workspace.id, a.user.id, "amazon 7D", "/campaigns", "mp=amazon&days=14");
    const views = await listViews(db, a.workspace.id, a.user.id, "/campaigns");
    expect(views.map((v) => [v.name, v.query])).toEqual([["Amazon 7d", "mp=amazon&days=14"]]);
    await deleteView(db, a.workspace.id, "someone-else", views[0].id).catch(() => undefined);
    expect(await listViews(db, a.workspace.id, a.user.id)).toHaveLength(1);
    await deleteView(db, a.workspace.id, a.user.id, views[0].id);
    expect(await listViews(db, a.workspace.id, a.user.id)).toHaveLength(0);
  });
});

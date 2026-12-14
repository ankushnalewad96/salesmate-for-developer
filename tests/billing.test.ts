import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { verifyWebhookSignature } from "@/lib/billing/razorpay";
import { getDb, type DB } from "@/lib/db";
import { subscriptions, workspaces } from "@/lib/db/schema";
import { roleError } from "@/lib/auth/session";
import { addMember, createWorkspace, signUp, workspacesFor } from "@/lib/services/accounts";
import { runAutoRules } from "@/lib/services/automation";
import {
  applyProviderSubscription,
  assertWithinLimit,
  cancelSubscription,
  entitlementsForOwner,
  entitlementsForWorkspace,
  PlanLimitError,
  startCheckout,
  usageForOwner,
} from "@/lib/services/billing";
import { fakeFetch } from "./fake-fetch";

let db: DB;
beforeAll(async () => {
  db = await getDb();
});
afterEach(() => {
  delete process.env.BILLING_ENABLED;
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
});

let n = 0;
const newSeller = () => signUp(db, { email: `billing${++n}-${Date.now()}@example.com`, password: "password123" });

describe("billing off (self-hosted default)", () => {
  it("has no limits and every feature", async () => {
    const { user } = await newSeller();
    const ent = await entitlementsForOwner(db, user.id);
    expect(ent).toMatchObject({ enabled: false, active: true });
    for (let i = 0; i < 4; i++) await assertWithinLimit(db, { ownerId: user.id }, "workspaces");
  });
});

describe("plans and limits", () => {
  it("starts a 14-day Growth trial and enforces its limits", async () => {
    process.env.BILLING_ENABLED = "true";
    const { user, workspace } = await newSeller();
    const ent = await entitlementsForWorkspace(db, workspace.id);
    expect(ent).toMatchObject({ enabled: true, planId: "trial", status: "trialing", active: true, daysLeft: 14 });
    expect(ent.plan.workspaces).toBe(3);
    await createWorkspace(db, user.id, "Brand 2");
    await createWorkspace(db, user.id, "Brand 3");
    expect((await usageForOwner(db, user.id)).workspaces).toBe(3);
    await expect(assertWithinLimit(db, { ownerId: user.id }, "workspaces")).rejects.toThrow(/includes 3 seller workspaces/);
  });

  it("locks the account when the trial ends", async () => {
    process.env.BILLING_ENABLED = "true";
    const { user, workspace } = await newSeller();
    await entitlementsForOwner(db, user.id);
    await db.update(subscriptions).set({ trialEndsAt: new Date(Date.now() - 1000) }).where(eq(subscriptions.ownerId, user.id));
    expect((await entitlementsForWorkspace(db, workspace.id)).active).toBe(false);
    await expect(assertWithinLimit(db, { workspaceId: workspace.id }, "stores")).rejects.toBeInstanceOf(PlanLimitError);
  });

  it("only runs automatic rules on plans that include them", async () => {
    process.env.BILLING_ENABLED = "true";
    const { user, workspace } = await newSeller();
    await entitlementsForOwner(db, user.id);
    await db.update(subscriptions).set({ plan: "starter", status: "active" }).where(eq(subscriptions.ownerId, user.id));
    expect(await runAutoRules(db, workspace.id)).toBe(0);
  });

  it("covers an agency's client workspaces with the agency's subscription", async () => {
    process.env.BILLING_ENABLED = "true";
    const agency = await newSeller();
    const client = await createWorkspace(db, agency.user.id, "Client A");
    const [w] = await db.select().from(workspaces).where(eq(workspaces.id, client.id));
    expect(w.ownerId).toBe(agency.user.id);
    await db.insert(subscriptions).values({ ownerId: agency.user.id, plan: "agency", status: "active" }).onConflictDoUpdate({ target: subscriptions.ownerId, set: { plan: "agency", status: "active" } });
    expect((await entitlementsForWorkspace(db, client.id)).plan.workspaces).toBe(25);
  });
});

describe("Razorpay", () => {
  const setup = () => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_x";
    process.env.RAZORPAY_KEY_SECRET = "secret";
    let plans = 0;
    return fakeFetch([
      ["POST api.razorpay.com/v1/plans", () => ({ id: `plan_${++plans}` })],
      ["POST api.razorpay.com/v1/subscriptions", (_u, i) => ({ id: "sub_1", plan_id: i.json.plan_id, status: "created", short_url: "https://rzp.io/i/abc", notes: i.json.notes })],
      ["POST api.razorpay.com/v1/subscriptions/sub_1/cancel", () => ({ id: "sub_1", status: "active", current_end: 1_900_000_000 })],
    ]);
  };

  it("creates the plan once, schedules the first charge for the trial end and activates on webhook", async () => {
    const f = setup();
    const { user } = await newSeller();
    const r = await startCheckout(db, user.id, "growth", f.fetch as typeof fetch);
    expect(r.url).toBe("https://rzp.io/i/abc");
    const planCall = f.calls.find((c) => c.url.pathname.endsWith("/plans"))!;
    expect(planCall.body).toMatchObject({ period: "monthly", interval: 1, item: { amount: 499900, currency: "INR" } });
    expect(planCall.headers.authorization).toBe(`Basic ${Buffer.from("rzp_test_x:secret").toString("base64")}`);
    const subCall = f.calls.find((c) => c.url.pathname.endsWith("/subscriptions"))!;
    expect(subCall.body.notes).toEqual({ owner_id: user.id, plan: "growth" });
    expect(subCall.body.start_at).toBeGreaterThan(Date.now() / 1000 + 13 * 86400);

    // Second checkout reuses the cached plan id.
    await startCheckout(db, user.id, "growth", f.fetch as typeof fetch);
    expect(f.calls.filter((c) => c.url.pathname.endsWith("/plans"))).toHaveLength(1);

    await applyProviderSubscription(db, { id: "sub_1", plan_id: "plan_1", status: "authenticated", charge_at: 1_900_000_000, notes: { owner_id: user.id, plan: "growth" } });
    let ent = await entitlementsForOwner(db, user.id);
    expect(ent).toMatchObject({ planId: "growth", status: "active", active: true });

    await applyProviderSubscription(db, { id: "sub_1", plan_id: "plan_1", status: "halted", notes: { owner_id: user.id } });
    expect((await entitlementsForOwner(db, user.id)).status).toBe("past_due");

    await cancelSubscription(db, user.id, f.fetch as typeof fetch);
    ent = await entitlementsForOwner(db, user.id);
    expect(ent.status).toBe("cancelled");
    expect(ent.active).toBe(true); // until the period ends
    // A later "active" event (cycle not over) doesn't undo the cancellation.
    await applyProviderSubscription(db, { id: "sub_1", plan_id: "plan_1", status: "active", current_end: 1_900_000_000, notes: { owner_id: user.id } });
    expect((await entitlementsForOwner(db, user.id)).status).toBe("cancelled");
  });

  it("ignores events for unknown or replaced subscriptions", async () => {
    expect(await applyProviderSubscription(db, { id: "sub_unknown", plan_id: "p", status: "active" })).toBe(false);
  });

  it("verifies webhook signatures", () => {
    const body = JSON.stringify({ event: "subscription.activated" });
    const sig = createHmac("sha256", "whsec").update(body).digest("hex");
    expect(verifyWebhookSignature(body, sig, "whsec")).toBe(true);
    expect(verifyWebhookSignature(body, sig, "other")).toBe(false);
    expect(verifyWebhookSignature(body, null, "whsec")).toBe(false);
  });
});

describe("team", () => {
  it("invites people without an account and adds them on sign-up with the chosen role", async () => {
    const { workspace } = await newSeller();
    const email = `invitee-${Date.now()}@example.com`;
    expect(await addMember(db, workspace.id, email, "viewer")).toBe("invited");
    const { user } = await signUp(db, { email, password: "password123" });
    const list = await workspacesFor(db, user.id);
    expect(list.find((w) => w.id === workspace.id)?.role).toBe("viewer");
  });

  it("checks roles", () => {
    const ws = (role: string, suspended: string | null = null) => ({ role, suspended });
    expect(roleError(ws("viewer"), "member")).toMatch(/Analyst\) can't/);
    expect(roleError(ws("client"), "viewer")).toMatch(/can't/);
    expect(roleError(ws("member"), "member")).toBeNull();
    expect(roleError(ws("member"), "admin")).toMatch(/can't/);
    expect(roleError(ws("owner"), "admin")).toBeNull();
    expect(roleError(ws("admin"), "owner")).toMatch(/workspace owner/);
    expect(roleError(ws("owner", ""), "member")).toMatch(/suspended/);
  });
});

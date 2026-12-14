import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { isSuperAdmin } from "@/lib/admin";
import { roleError } from "@/lib/auth/session";
import { PLANS } from "@/lib/billing/plans";
import { getDb, type DB } from "@/lib/db";
import { subscriptions } from "@/lib/db/schema";
import { atLeast, staffOnlyPath } from "@/lib/roles";
import { addMember, createClientWorkspace, createSession, deleteWorkspace, signUp, userForSession, workspacesFor } from "@/lib/services/accounts";
import { customerState, endAccess, extendTrial, listCustomers, platformStats, setPlanManually, setSuspended } from "@/lib/services/admin";
import { applyPlanOverrides, entitlementsForOwner, ensureSubscription, setPlanOverrides } from "@/lib/services/billing";

let db: DB;
beforeAll(async () => {
  db = await getDb();
});
afterEach(() => {
  delete process.env.BILLING_ENABLED;
  delete process.env.SUPER_ADMIN_EMAILS;
});

let n = 0;
const person = () => signUp(db, { email: `roles${++n}-${Date.now()}@example.com`, password: "password123" });

describe("roles", () => {
  it("ranks roles and keeps client logins out of agency pages", () => {
    expect(atLeast("client", "viewer")).toBe(false);
    expect(atLeast("viewer", "viewer")).toBe(true);
    expect(atLeast("member", "admin")).toBe(false);
    expect(roleError({ role: "client", suspended: null }, "member")).toMatch(/Client \(brand\)\) can't/);
    for (const p of ["/stores", "/clients", "/settings", "/billing", "/automation", "/stores/x"]) expect(staffOnlyPath(p)).toBe(true);
    for (const p of ["/", "/campaigns", "/retail", "/search-query", "/assistant", "/boards"]) expect(staffOnlyPath(p)).toBe(false);
  });

  it("creates client workspaces under the agency owner and gives agency admins access", async () => {
    const owner = await person();
    const admin = await person();
    const manager = await person();
    await addMember(db, owner.workspace.id, admin.user.email, "admin");
    await addMember(db, owner.workspace.id, manager.user.email, "member");
    // An admin creates a client: billed to the owner, the owner owns it, admins get admin.
    const client = await createClientWorkspace(db, admin.user.id, owner.workspace.id, "Brand A");
    expect(client.ownerId).toBe(owner.user.id);
    const roleIn = async (userId: string) => (await workspacesFor(db, userId)).find((w) => w.id === client.id)?.role;
    expect(await roleIn(owner.user.id)).toBe("owner");
    expect(await roleIn(admin.user.id)).toBe("admin");
    // Managers only see clients they're assigned to.
    expect(await roleIn(manager.user.id)).toBeUndefined();
    await addMember(db, client.id, manager.user.email, "member");
    expect(await roleIn(manager.user.id)).toBe("member");
    // A brand's client login sees only its own workspace.
    const brand = await person();
    await addMember(db, client.id, brand.user.email, "client");
    const brandWs = (await workspacesFor(db, brand.user.id)).filter((w) => w.role === "client");
    expect(brandWs.map((w) => w.id)).toEqual([client.id]);
  });

  it("puts invited people straight into their team's workspace, without an empty one of their own", async () => {
    const owner = await person();
    const email = `brand-${Date.now()}@example.com`;
    await addMember(db, owner.workspace.id, email, "client");
    const brand = await signUp(db, { email, password: "password123" });
    expect(brand.workspace.id).toBe(owner.workspace.id);
    expect(await workspacesFor(db, brand.user.id)).toEqual([expect.objectContaining({ id: owner.workspace.id, role: "client" })]);
  });

  it("lets only the owner delete a workspace, never their last one", async () => {
    const owner = await person();
    const admin = await person();
    const client = await createClientWorkspace(db, owner.user.id, owner.workspace.id, "Brand B");
    await addMember(db, client.id, admin.user.email, "admin");
    await expect(deleteWorkspace(db, admin.user.id, client.id)).rejects.toThrow(/owner/);
    await deleteWorkspace(db, owner.user.id, client.id);
    expect((await workspacesFor(db, owner.user.id)).map((w) => w.id)).toEqual([owner.workspace.id]);
    await expect(deleteWorkspace(db, owner.user.id, owner.workspace.id)).rejects.toThrow(/only workspace/);
  });
});

describe("platform admin", () => {
  it("reads super admins from SUPER_ADMIN_EMAILS", () => {
    process.env.SUPER_ADMIN_EMAILS = " Boss@Example.com, ops@example.com ";
    expect(isSuperAdmin("boss@example.com")).toBe(true);
    expect(isSuperAdmin("someone@example.com")).toBe(false);
    delete process.env.SUPER_ADMIN_EMAILS;
    expect(isSuperAdmin("boss@example.com")).toBe(false);
  });

  it("marks support sessions with the admin who opened them", async () => {
    const admin = await person();
    const customer = await person();
    const s = await createSession(db, customer.user.id, { impersonatorId: admin.user.id, hours: 1 });
    const u = await userForSession(db, s.token);
    expect(u).toMatchObject({ id: customer.user.id, impersonatorId: admin.user.id });
    expect(s.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(3_600_000);
  });

  it("lists customers with MRR, trials, comps and churn, and controls their plans", async () => {
    process.env.BILLING_ENABLED = "true";
    const paying = await person();
    const trial = await person();
    const comped = await person();
    const churned = await person();
    await ensureSubscription(db, paying.user.id);
    await db.update(subscriptions).set({ plan: "growth", status: "active", provider: "razorpay" }).where(eq(subscriptions.ownerId, paying.user.id));
    await ensureSubscription(db, trial.user.id);
    await setPlanManually(db, comped.user.id, "agency", 3);
    await ensureSubscription(db, churned.user.id);
    await endAccess(db, churned.user.id);

    const rows = await listCustomers(db);
    const state = (id: string) => rows.find((r) => r.id === id)?.state;
    expect(state(paying.user.id)).toBe("paying");
    expect(state(trial.user.id)).toBe("trial");
    expect(state(comped.user.id)).toBe("comped");
    expect(state(churned.user.id)).toBe("expired");
    const s = platformStats(rows);
    expect(s.mrr).toBe(PLANS.growth.priceInr);
    expect(s.comped).toBe(1);
    expect(s.churned30d).toBeGreaterThanOrEqual(1);
    expect(s.signups30d).toBe(rows.length);

    // Extending a trial and suspending
    await extendTrial(db, trial.user.id, 10);
    const ent = await entitlementsForOwner(db, trial.user.id);
    expect(ent.daysLeft).toBeGreaterThanOrEqual(23);
    await setSuspended(db, paying.user.id, true, "Chargeback");
    const susp = await entitlementsForOwner(db, paying.user.id);
    expect(susp).toMatchObject({ active: false, suspended: "Chargeback" });
    expect(customerState((await listCustomers(db)).find((r) => r.id === paying.user.id)!.subscription)).toBe("suspended");
    // Suspension also applies when billing isn't enabled
    delete process.env.BILLING_ENABLED;
    expect((await entitlementsForOwner(db, paying.user.id)).active).toBe(false);
    await setSuspended(db, paying.user.id, false);
    expect((await entitlementsForOwner(db, paying.user.id)).active).toBe(true);
  });

  it("applies admin-edited plan prices and limits", async () => {
    const before = PLANS.starter.priceInr;
    await setPlanOverrides(db, { starter: { priceInr: 2499, aiQuestions: 150 } });
    expect(PLANS.starter.priceInr).toBe(2499);
    expect(PLANS.starter.aiQuestions).toBe(150);
    await setPlanOverrides(db, {});
    await applyPlanOverrides(db, true);
    expect(PLANS.starter.priceInr).toBe(before);
  });
});

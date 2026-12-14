import { and, count, eq, inArray, ne } from "drizzle-orm";
import { GRACE_DAYS, PLANS, TRIAL_DAYS, TRIAL_PLAN, isPlanId, type Feature, type Plan, type PlanId } from "../billing/plans";
import { RazorpayClient, razorpayConfig, type RazorpaySubscription } from "../billing/razorpay";
import type { DB } from "../db";
import { appConfig, invites, memberships, stores, subscriptions, users, workspaces } from "../db/schema";

export type Subscription = typeof subscriptions.$inferSelect;
const DAY = 86_400_000;

/** Billing is enforced only when a payment provider is configured (or BILLING_ENABLED=true). Self-hosted installs stay unlimited. */
export const billingEnabled = () => razorpayConfig() != null || process.env.BILLING_ENABLED === "true";

export class PlanLimitError extends Error {}

export async function ensureSubscription(db: DB, ownerId: string): Promise<Subscription> {
  const [existing] = await db.select().from(subscriptions).where(eq(subscriptions.ownerId, ownerId));
  if (existing) return existing;
  await db
    .insert(subscriptions)
    .values({ ownerId, plan: "trial", status: "trialing", trialEndsAt: new Date(Date.now() + TRIAL_DAYS * DAY) })
    .onConflictDoNothing();
  const [row] = await db.select().from(subscriptions).where(eq(subscriptions.ownerId, ownerId));
  return row;
}

/** The billing owner of a workspace. */
export async function ownerOf(db: DB, workspaceId: string): Promise<string | null> {
  const [w] = await db.select({ ownerId: workspaces.ownerId }).from(workspaces).where(eq(workspaces.id, workspaceId));
  if (w?.ownerId) return w.ownerId;
  const [m] = await db
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.role, "owner")));
  return m?.userId ?? null;
}

export interface Entitlements {
  enabled: boolean;
  /** Plan whose limits apply right now (the trial uses Growth) */
  plan: Plan;
  planId: PlanId | "trial";
  status: Subscription["status"];
  /** False when the trial ended or payment lapsed: the app shows the billing page */
  active: boolean;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
  daysLeft: number | null;
  subscription: Subscription | null;
  /** Set when a platform admin suspended the account: the reason (may be empty). Everything is locked. */
  suspended: string | null;
}

function evaluate(sub: Subscription, now = Date.now()): Omit<Entitlements, "enabled" | "subscription" | "suspended"> {
  const planId = sub.plan as PlanId | "trial";
  const plan = planId === "trial" ? TRIAL_PLAN : PLANS[planId];
  const end = sub.currentPeriodEnd?.getTime() ?? 0;
  let active: boolean;
  switch (sub.status) {
    case "trialing":
      active = (sub.trialEndsAt?.getTime() ?? 0) > now;
      break;
    case "active":
      active = true;
      break;
    case "past_due":
      active = Math.max(end, sub.updatedAt.getTime()) + GRACE_DAYS * DAY > now;
      break;
    case "cancelled":
      active = end > now;
      break;
    default:
      active = false;
  }
  const until = sub.status === "trialing" ? sub.trialEndsAt : sub.currentPeriodEnd;
  return {
    plan,
    planId,
    status: sub.status,
    active,
    trialEndsAt: sub.trialEndsAt,
    currentPeriodEnd: sub.currentPeriodEnd,
    daysLeft: until ? Math.max(0, Math.ceil((until.getTime() - now) / DAY)) : null,
  };
}

const UNLIMITED: Plan = { ...PLANS.agency, workspaces: Infinity, stores: Infinity, seats: Infinity, aiQuestions: Infinity };

/** The suspension reason when a platform admin suspended this billing owner, else null. */
export async function suspensionOf(db: DB, ownerId: string | null): Promise<string | null> {
  if (!ownerId) return null;
  const [s] = await db.select({ at: subscriptions.suspendedAt, reason: subscriptions.suspendedReason }).from(subscriptions).where(eq(subscriptions.ownerId, ownerId));
  return s?.at ? (s.reason ?? "") : null;
}

export async function entitlementsForOwner(db: DB, ownerId: string | null): Promise<Entitlements> {
  await applyPlanOverrides(db);
  if (!billingEnabled() || !ownerId) {
    const suspended = await suspensionOf(db, ownerId);
    return { enabled: false, plan: UNLIMITED, planId: "agency", status: "active", active: suspended == null, trialEndsAt: null, currentPeriodEnd: null, daysLeft: null, subscription: null, suspended };
  }
  const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, ownerId));
  if (u?.email.endsWith("@guest.invalid")) {
    return { enabled: true, plan: TRIAL_PLAN, planId: "trial", status: "trialing", active: true, trialEndsAt: null, currentPeriodEnd: null, daysLeft: null, subscription: null, suspended: null };
  }
  const sub = await ensureSubscription(db, ownerId);
  const suspended = sub.suspendedAt ? (sub.suspendedReason ?? "") : null;
  const ev = evaluate(sub);
  return { enabled: true, subscription: sub, ...ev, active: ev.active && suspended == null, suspended };
}

// ---------- plan overrides (set by platform admins) ----------

export type PlanOverride = Partial<Pick<Plan, "priceInr" | "aiQuestions" | "workspaces" | "stores" | "seats">>;
export const PLAN_OVERRIDE_FIELDS = ["priceInr", "aiQuestions", "workspaces", "stores", "seats"] as const;
const PLAN_DEFAULTS: Record<PlanId, Plan> = structuredClone(PLANS);
const OVERRIDES_KEY = "plan_overrides";
let overridesLoadedAt = 0;

/**
 * Applies admin-edited prices and limits to the PLANS table in this server process.
 * Cached for 30 seconds, so an edit reaches every server copy within that time.
 */
export async function applyPlanOverrides(db: DB, force = false) {
  if (!force && Date.now() - overridesLoadedAt < 30_000) return;
  overridesLoadedAt = Date.now();
  const [row] = await db.select().from(appConfig).where(eq(appConfig.key, OVERRIDES_KEY));
  let o: Partial<Record<PlanId, PlanOverride>> = {};
  try {
    o = row ? JSON.parse(row.value) : {};
  } catch {
    o = {};
  }
  for (const id of Object.keys(PLANS) as PlanId[]) Object.assign(PLANS[id], PLAN_DEFAULTS[id], o[id] ?? {});
}

export async function getPlanOverrides(db: DB): Promise<Partial<Record<PlanId, PlanOverride>>> {
  const [row] = await db.select().from(appConfig).where(eq(appConfig.key, OVERRIDES_KEY));
  try {
    return row ? JSON.parse(row.value) : {};
  } catch {
    return {};
  }
}

export const planDefaults = (id: PlanId) => PLAN_DEFAULTS[id];

export async function setPlanOverrides(db: DB, value: Partial<Record<PlanId, PlanOverride>>) {
  const json = JSON.stringify(value);
  await db.insert(appConfig).values({ key: OVERRIDES_KEY, value: json }).onConflictDoUpdate({ target: appConfig.key, set: { value: json, updatedAt: new Date() } });
  await applyPlanOverrides(db, true);
}

export async function entitlementsForWorkspace(db: DB, workspaceId: string) {
  return entitlementsForOwner(db, await ownerOf(db, workspaceId));
}

export async function usageForOwner(db: DB, ownerId: string) {
  const owned = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.ownerId, ownerId));
  const ids = owned.map((w) => w.id);
  if (!ids.length) return { workspaces: 0, stores: 0, seats: 1 };
  const [{ n: storeCount }] = await db
    .select({ n: count() })
    .from(stores)
    .where(and(inArray(stores.workspaceId, ids), ne(stores.source, "none"), ne(stores.source, "sample")));
  const people = await db.selectDistinct({ userId: memberships.userId }).from(memberships).where(inArray(memberships.workspaceId, ids));
  const pending = await db.selectDistinct({ email: invites.email }).from(invites).where(inArray(invites.workspaceId, ids));
  return { workspaces: ids.length, stores: Number(storeCount), seats: people.length + pending.length };
}

const LIMIT_TEXT = { workspaces: "seller workspaces", stores: "connected marketplace accounts", seats: "team members" } as const;

/** Throws when adding one more of `kind` would exceed the owner's plan. */
export async function assertWithinLimit(db: DB, workspaceIdOrOwner: { workspaceId: string } | { ownerId: string }, kind: keyof typeof LIMIT_TEXT) {
  if (!billingEnabled()) return;
  const ownerId = "ownerId" in workspaceIdOrOwner ? workspaceIdOrOwner.ownerId : await ownerOf(db, workspaceIdOrOwner.workspaceId);
  if (!ownerId) return;
  const ent = await entitlementsForOwner(db, ownerId);
  if (!ent.active) throw new PlanLimitError("Your plan isn't active. Choose a plan on the Billing page to continue.");
  const used = (await usageForOwner(db, ownerId))[kind];
  const limit = ent.plan[kind];
  if (used + 1 > limit) {
    const name = ent.planId === "trial" ? "trial" : `${ent.plan.name} plan`;
    throw new PlanLimitError(`Your ${name} includes ${limit} ${LIMIT_TEXT[kind]}. Upgrade on the Billing page to add more.`);
  }
}

export async function hasFeature(db: DB, workspaceId: string, feature: Feature) {
  const ent = await entitlementsForWorkspace(db, workspaceId);
  return ent.active && ent.plan.features[feature];
}

// ---------- payment provider ----------

function client(fetchImpl?: typeof fetch) {
  const cfg = razorpayConfig();
  if (!cfg) throw new Error("Payments aren't set up yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the server settings.");
  return new RazorpayClient(cfg, fetchImpl);
}

async function providerPlanId(db: DB, rp: RazorpayClient, plan: Plan) {
  // Keyed by price so a price change creates a new provider plan.
  const key = `razorpay_plan:${plan.id}:${plan.priceInr}`;
  const [row] = await db.select().from(appConfig).where(eq(appConfig.key, key));
  if (row) return row.value;
  const created = await rp.createPlan(plan.name, plan.priceInr);
  await db.insert(appConfig).values({ key, value: created.id }).onConflictDoNothing();
  const [again] = await db.select().from(appConfig).where(eq(appConfig.key, key));
  return again.value;
}

/**
 * Starts a subscription (returns the hosted payment page) or switches the plan of a
 * running one. During a trial the first charge is scheduled for the trial end.
 */
export async function startCheckout(db: DB, ownerId: string, planId: Exclude<PlanId, "free">, fetchImpl?: typeof fetch): Promise<{ url?: string; changed?: boolean }> {
  const rp = client(fetchImpl);
  const sub = await ensureSubscription(db, ownerId);
  const plan = PLANS[planId];
  const providerPlan = await providerPlanId(db, rp, plan);
  if (sub.providerSubscriptionId && (sub.status === "active" || sub.status === "past_due")) {
    if (sub.plan === planId) throw new Error(`You're already on the ${plan.name} plan`);
    const updated = await rp.changePlan(sub.providerSubscriptionId, providerPlan);
    await db.update(subscriptions).set({ pendingPlan: planId, updatedAt: new Date() }).where(eq(subscriptions.ownerId, ownerId));
    await applyProviderSubscription(db, { ...updated, notes: { ...updated.notes, plan: planId, owner_id: ownerId } });
    return { changed: true };
  }
  const trialLeft = sub.status === "trialing" && sub.trialEndsAt && sub.trialEndsAt.getTime() > Date.now() + 3_600_000;
  const created = await rp.createSubscription(providerPlan, { owner_id: ownerId, plan: planId }, trialLeft ? Math.floor(sub.trialEndsAt!.getTime() / 1000) : undefined);
  await db
    .update(subscriptions)
    .set({ pendingPlan: planId, provider: "razorpay", providerSubscriptionId: created.id, updatedAt: new Date() })
    .where(eq(subscriptions.ownerId, ownerId));
  if (!created.short_url) throw new Error("Razorpay didn't return a payment link");
  return { url: created.short_url };
}

const STATUS: Partial<Record<RazorpaySubscription["status"], Subscription["status"]>> = {
  authenticated: "active",
  active: "active",
  pending: "past_due",
  halted: "past_due",
  paused: "past_due",
  cancelled: "cancelled",
  completed: "expired",
  expired: "expired",
};

/** Applies a provider subscription (from a webhook or a refresh) to our record. Idempotent. */
export async function applyProviderSubscription(db: DB, s: RazorpaySubscription): Promise<boolean> {
  const [row] = s.notes?.owner_id
    ? await db.select().from(subscriptions).where(eq(subscriptions.ownerId, s.notes.owner_id))
    : await db.select().from(subscriptions).where(eq(subscriptions.providerSubscriptionId, s.id));
  if (!row) return false;
  // An owner who moved to Free has no provider subscription; late events for the old one don't apply.
  if (row.plan === "free" && !row.providerSubscriptionId) return false;
  // Ignore events for an older subscription that was replaced.
  if (row.providerSubscriptionId && row.providerSubscriptionId !== s.id) return false;
  let status = STATUS[s.status];
  if (!status) return true; // "created": checkout not finished yet
  // A subscription cancelled at cycle end still reports "active" until then.
  if (row.status === "cancelled" && status === "active") status = "cancelled";
  const plan = isPlanId(s.notes?.plan) ? s.notes!.plan : isPlanId(row.pendingPlan) ? row.pendingPlan : row.plan;
  const periodEnd = s.current_end ? new Date(s.current_end * 1000) : s.charge_at ? new Date(s.charge_at * 1000) : row.currentPeriodEnd;
  await db
    .update(subscriptions)
    .set({
      status,
      plan: status === "active" ? (plan as PlanId) : row.plan === "trial" && status !== "expired" ? (plan as PlanId) : row.plan,
      pendingPlan: status === "active" ? null : row.pendingPlan,
      currentPeriodEnd: periodEnd,
      provider: "razorpay",
      providerSubscriptionId: s.id,
      updatedAt: new Date(),
    })
    .where(eq(subscriptions.ownerId, row.ownerId));
  return true;
}

/**
 * Moves the owner to the Free plan: no charges, never expires, Free limits apply to anything new.
 * A running paid subscription has to be cancelled (and run out) first so nobody loses paid days by accident.
 */
export async function switchToFree(db: DB, ownerId: string) {
  const sub = await ensureSubscription(db, ownerId);
  if (sub.plan === "free" && sub.status === "active") throw new Error("You're already on the Free plan");
  const paidUntil = sub.currentPeriodEnd?.getTime() ?? 0;
  if (sub.providerSubscriptionId && (sub.status === "active" || sub.status === "past_due")) throw new Error("Cancel your paid subscription first. You can switch to Free once it ends.");
  if (sub.status === "cancelled" && paidUntil > Date.now()) throw new Error("Your paid plan is still running. You can switch to Free once it ends.");
  await db
    .update(subscriptions)
    .set({ plan: "free", status: "active", pendingPlan: null, currentPeriodEnd: null, providerSubscriptionId: null, updatedAt: new Date() })
    .where(eq(subscriptions.ownerId, ownerId));
}

export async function refreshFromProvider(db: DB, ownerId: string, fetchImpl?: typeof fetch) {
  const sub = await ensureSubscription(db, ownerId);
  if (!sub.providerSubscriptionId || !razorpayConfig()) return sub;
  const s = await client(fetchImpl).getSubscription(sub.providerSubscriptionId);
  await applyProviderSubscription(db, { ...s, notes: { ...s.notes, owner_id: ownerId } });
  return ensureSubscription(db, ownerId);
}

export async function cancelSubscription(db: DB, ownerId: string, fetchImpl?: typeof fetch) {
  const sub = await ensureSubscription(db, ownerId);
  if (!sub.providerSubscriptionId) throw new Error("There's no paid subscription to cancel");
  const s = await client(fetchImpl).cancel(sub.providerSubscriptionId, true);
  // Cancelled at cycle end: no further charges, access continues until the period ends.
  await db
    .update(subscriptions)
    .set({ status: "cancelled", currentPeriodEnd: s.current_end ? new Date(s.current_end * 1000) : sub.currentPeriodEnd, updatedAt: new Date() })
    .where(eq(subscriptions.ownerId, ownerId));
}


/** For public pages (landing, pricing): applies admin price edits when a database is configured, and never fails the page. */
export async function applyPlanOverridesForPublicPage() {
  if (!process.env.DATABASE_URL) return;
  try {
    const { getDb } = await import("../db");
    await applyPlanOverrides(await getDb());
  } catch (e) {
    console.error("plan overrides", e);
  }
}

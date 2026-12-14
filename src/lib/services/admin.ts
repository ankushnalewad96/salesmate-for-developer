/**
 * Platform-wide views and controls for super admins: every customer (billing owner),
 * their plan and usage, revenue, signups and churn.
 */
import { and, count, desc, eq, gte, inArray, isNull, max, ne, not, like } from "drizzle-orm";
import { isPlanId, PLANS, TRIAL_DAYS, type PlanId } from "../billing/plans";
import type { DB } from "../db";
import { aiMessages, memberships, sessions, stores, subscriptions, users, workspaces } from "../db/schema";
import { applyPlanOverrides, ensureSubscription, type Subscription } from "./billing";

const DAY = 86_400_000;
const GUEST = "%@guest.invalid";

export type CustomerState = "trial" | "trial-ended" | "paying" | "comped" | "past-due" | "cancelled" | "expired" | "suspended" | "no-plan";

/** One word for where the customer is, used for filters and badges. */
export function customerState(sub: Subscription | null, now = Date.now()): CustomerState {
  if (!sub) return "no-plan";
  if (sub.suspendedAt) return "suspended";
  switch (sub.status) {
    case "trialing":
      return (sub.trialEndsAt?.getTime() ?? 0) > now ? "trial" : "trial-ended";
    case "active":
      return sub.provider === "manual" ? "comped" : "paying";
    case "past_due":
      return "past-due";
    case "cancelled":
      return "cancelled";
    default:
      return "expired";
  }
}

/** Monthly recurring revenue from this subscription in rupees (paying or past-due, not comped). */
export function mrrOf(sub: Subscription | null): number {
  if (!sub || sub.suspendedAt || sub.provider === "manual") return 0;
  if (sub.status !== "active" && sub.status !== "past_due") return 0;
  return isPlanId(sub.plan) ? PLANS[sub.plan].priceInr : 0;
}

export interface CustomerRow {
  id: string;
  email: string;
  name: string;
  signedUpAt: Date;
  lastLoginAt: Date | null;
  workspaces: number;
  stores: number;
  seats: number;
  aiQuestionsThisMonth: number;
  plan: string;
  state: CustomerState;
  mrr: number;
  /** Trial end, or end of the paid/comped period */
  until: Date | null;
  subscription: Subscription | null;
}

const monthStart = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
};

/** Every customer: each non-guest user who owns at least one workspace. */
export async function listCustomers(db: DB): Promise<CustomerRow[]> {
  await applyPlanOverrides(db);
  const owners = await db
    .selectDistinct({ id: users.id, email: users.email, name: users.name, createdAt: users.createdAt })
    .from(users)
    .innerJoin(workspaces, eq(workspaces.ownerId, users.id))
    .where(not(like(users.email, GUEST)));
  if (!owners.length) return [];
  const ids = owners.map((o) => o.id);

  const [subs, wsRows, storeRows, seatRows, aiRows, loginRows] = await Promise.all([
    db.select().from(subscriptions).where(inArray(subscriptions.ownerId, ids)),
    db.select({ ownerId: workspaces.ownerId, n: count() }).from(workspaces).where(inArray(workspaces.ownerId, ids)).groupBy(workspaces.ownerId),
    db
      .select({ ownerId: workspaces.ownerId, n: count() })
      .from(stores)
      .innerJoin(workspaces, eq(workspaces.id, stores.workspaceId))
      .where(and(inArray(workspaces.ownerId, ids), ne(stores.source, "none"), ne(stores.source, "sample")))
      .groupBy(workspaces.ownerId),
    db
      .selectDistinct({ ownerId: workspaces.ownerId, userId: memberships.userId })
      .from(memberships)
      .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
      .where(inArray(workspaces.ownerId, ids)),
    db
      .select({ ownerId: aiMessages.ownerId, n: count() })
      .from(aiMessages)
      .where(and(inArray(aiMessages.ownerId, ids), gte(aiMessages.createdAt, monthStart())))
      .groupBy(aiMessages.ownerId),
    db
      .select({ userId: sessions.userId, at: max(sessions.createdAt) })
      .from(sessions)
      .where(and(inArray(sessions.userId, ids), isNull(sessions.impersonatorId)))
      .groupBy(sessions.userId),
  ]);
  const byOwner = <T extends { ownerId: string | null }>(rows: T[]) => new Map(rows.map((r) => [r.ownerId ?? "", r]));
  const subMap = new Map(subs.map((s) => [s.ownerId, s]));
  const wsMap = byOwner(wsRows);
  const storeMap = byOwner(storeRows);
  const aiMap = byOwner(aiRows);
  const seats = new Map<string, number>();
  for (const r of seatRows) seats.set(r.ownerId ?? "", (seats.get(r.ownerId ?? "") ?? 0) + 1);
  const logins = new Map(loginRows.map((r) => [r.userId, r.at]));

  return owners
    .map((o) => {
      const sub = subMap.get(o.id) ?? null;
      return {
        id: o.id,
        email: o.email,
        name: o.name,
        signedUpAt: o.createdAt,
        lastLoginAt: logins.get(o.id) ? new Date(logins.get(o.id) as unknown as string) : null,
        workspaces: Number(wsMap.get(o.id)?.n ?? 0),
        stores: Number(storeMap.get(o.id)?.n ?? 0),
        seats: seats.get(o.id) ?? 0,
        aiQuestionsThisMonth: Number(aiMap.get(o.id)?.n ?? 0),
        plan: sub ? (sub.plan === "trial" ? "Trial" : (PLANS[sub.plan as PlanId]?.name ?? sub.plan)) : "None",
        state: customerState(sub),
        mrr: mrrOf(sub),
        until: sub ? (sub.status === "trialing" ? sub.trialEndsAt : sub.currentPeriodEnd) : null,
        subscription: sub,
      };
    })
    .sort((a, b) => b.signedUpAt.getTime() - a.signedUpAt.getTime());
}

export interface PlatformStats {
  customers: number;
  mrr: number;
  paying: number;
  comped: number;
  trials: number;
  trialsEnded: number;
  pastDue: number;
  suspended: number;
  signups30d: number;
  churned30d: number;
  /** Paying share of customers whose trial has finished */
  trialConversionPct: number | null;
  byPlan: { plan: string; customers: number; mrr: number }[];
  /** Newest month last */
  months: { month: string; signups: number; churned: number }[];
}

export function platformStats(rows: CustomerRow[], now = Date.now()): PlatformStats {
  const since = now - 30 * DAY;
  const n = (s: CustomerState) => rows.filter((r) => r.state === s).length;
  const churnedAt = (r: CustomerRow) => (r.subscription && (r.state === "cancelled" || r.state === "expired") ? r.subscription.updatedAt.getTime() : null);
  const decided = rows.filter((r) => r.state !== "trial" && r.state !== "no-plan").length;
  const months: PlatformStats["months"] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now);
    const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1);
    const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i + 1, 1);
    months.push({
      month: new Date(start).toISOString().slice(0, 7),
      signups: rows.filter((r) => r.signedUpAt.getTime() >= start && r.signedUpAt.getTime() < end).length,
      churned: rows.filter((r) => {
        const t = churnedAt(r);
        return t != null && t >= start && t < end;
      }).length,
    });
  }
  return {
    customers: rows.length,
    mrr: rows.reduce((a, r) => a + r.mrr, 0),
    paying: n("paying") + n("past-due"),
    comped: n("comped"),
    trials: n("trial"),
    trialsEnded: n("trial-ended"),
    pastDue: n("past-due"),
    suspended: n("suspended"),
    signups30d: rows.filter((r) => r.signedUpAt.getTime() >= since).length,
    churned30d: rows.filter((r) => (churnedAt(r) ?? 0) >= since).length,
    trialConversionPct: decided ? ((n("paying") + n("past-due")) / decided) * 100 : null,
    byPlan: (["starter", "growth", "agency"] as PlanId[]).map((p) => {
      const on = rows.filter((r) => r.subscription?.plan === p && (r.state === "paying" || r.state === "past-due" || r.state === "comped"));
      return { plan: PLANS[p].name, customers: on.length, mrr: on.reduce((a, r) => a + r.mrr, 0) };
    }),
    months,
  };
}

export async function customerDetail(db: DB, ownerId: string) {
  const [user] = await db.select({ id: users.id, email: users.email, name: users.name, createdAt: users.createdAt }).from(users).where(eq(users.id, ownerId));
  if (!user) return null;
  const row = (await listCustomers(db)).find((r) => r.id === ownerId) ?? null;
  const ws = await db.select().from(workspaces).where(eq(workspaces.ownerId, ownerId)).orderBy(workspaces.createdAt);
  const ids = ws.map((w) => w.id);
  const [storeRows, people] = ids.length
    ? await Promise.all([
        db.select().from(stores).where(inArray(stores.workspaceId, ids)),
        db
          .select({ workspaceId: memberships.workspaceId, userId: users.id, email: users.email, role: memberships.role })
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(inArray(memberships.workspaceId, ids)),
      ])
    : [[], []];
  const recentAi = await db.select().from(aiMessages).where(eq(aiMessages.ownerId, ownerId)).orderBy(desc(aiMessages.createdAt)).limit(5);
  return {
    user,
    row,
    workspaces: ws.map((w) => ({
      ...w,
      stores: storeRows.filter((s) => s.workspaceId === w.id),
      people: people.filter((p) => p.workspaceId === w.id),
    })),
    recentAi,
  };
}

// ---------- controls ----------

export async function extendTrial(db: DB, ownerId: string, days: number) {
  if (!Number.isFinite(days) || days < 1 || days > 365) throw new Error("Days must be between 1 and 365");
  const sub = await ensureSubscription(db, ownerId);
  const base = sub.status === "trialing" && sub.trialEndsAt && sub.trialEndsAt.getTime() > Date.now() ? sub.trialEndsAt.getTime() : Date.now();
  await db
    .update(subscriptions)
    .set({ plan: "trial", status: "trialing", trialEndsAt: new Date(base + days * DAY), updatedAt: new Date() })
    .where(eq(subscriptions.ownerId, ownerId));
}

/** Gives the customer a plan without payment (comp) for some months. Not counted in MRR. */
export async function setPlanManually(db: DB, ownerId: string, plan: PlanId, months: number) {
  if (!isPlanId(plan)) throw new Error("Pick a plan");
  if (!Number.isFinite(months) || months < 1 || months > 36) throw new Error("Months must be between 1 and 36");
  await ensureSubscription(db, ownerId);
  await db
    .update(subscriptions)
    .set({ plan, status: "active", provider: "manual", pendingPlan: null, currentPeriodEnd: new Date(Date.now() + months * 30 * DAY), updatedAt: new Date() })
    .where(eq(subscriptions.ownerId, ownerId));
}

/** Ends a comped plan or trial right away (paid subscriptions are cancelled by the customer or in Razorpay). */
export async function endAccess(db: DB, ownerId: string) {
  await ensureSubscription(db, ownerId);
  await db.update(subscriptions).set({ status: "expired", trialEndsAt: new Date(), currentPeriodEnd: new Date(), updatedAt: new Date() }).where(eq(subscriptions.ownerId, ownerId));
}

export async function setSuspended(db: DB, ownerId: string, suspended: boolean, reason = "") {
  await ensureSubscription(db, ownerId);
  await db
    .update(subscriptions)
    .set({ suspendedAt: suspended ? new Date() : null, suspendedReason: suspended ? reason.slice(0, 300) || null : null, updatedAt: new Date() })
    .where(eq(subscriptions.ownerId, ownerId));
}

export const DEFAULT_TRIAL_DAYS = TRIAL_DAYS;

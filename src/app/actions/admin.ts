"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isSuperAdmin, requireSuperAdmin } from "@/lib/admin";
import { currentUser, SESSION_COOKIE, setSessionCookie, WORKSPACE_COOKIE } from "@/lib/auth/session";
import { isPlanId, PLAN_LIST } from "@/lib/billing/plans";
import { getDb } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { createSession, deleteSession, userForSession } from "@/lib/services/accounts";
import { endAccess, extendTrial, setPlanManually, setSuspended } from "@/lib/services/admin";
import { PLAN_OVERRIDE_FIELDS, planDefaults, setPlanOverrides, type PlanOverride } from "@/lib/services/billing";
import { eq } from "drizzle-orm";

export type AdminState = { ok?: string; error?: string } | undefined;
const RETURN_COOKIE = "sa_admin_return";

async function run(fn: () => Promise<void>, ok: string, paths: string[]): Promise<AdminState> {
  try {
    await fn();
  } catch (e) {
    return { error: (e as Error).message };
  }
  for (const p of paths) revalidatePath(p);
  return { ok };
}

const ownerFrom = (form: FormData) => String(form.get("ownerId") ?? "");

export async function extendTrialAction(_: AdminState, form: FormData): Promise<AdminState> {
  await requireSuperAdmin();
  const db = await getDb();
  const id = ownerFrom(form);
  const days = Number(form.get("days"));
  return run(() => extendTrial(db, id, days), `Trial extended by ${days} days`, ["/admin", `/admin/customers/${id}`]);
}

export async function setPlanAction(_: AdminState, form: FormData): Promise<AdminState> {
  await requireSuperAdmin();
  const db = await getDb();
  const id = ownerFrom(form);
  const plan = form.get("plan");
  const months = Number(form.get("months"));
  if (!isPlanId(plan)) return { error: "Pick a plan" };
  return run(() => setPlanManually(db, id, plan, months), `Plan set for ${months} month${months === 1 ? "" : "s"} (free, not billed)`, ["/admin", `/admin/customers/${id}`]);
}

export async function endAccessAction(_: AdminState, form: FormData): Promise<AdminState> {
  await requireSuperAdmin();
  const db = await getDb();
  const id = ownerFrom(form);
  return run(() => endAccess(db, id), "Access ended", ["/admin", `/admin/customers/${id}`]);
}

export async function suspendAction(_: AdminState, form: FormData): Promise<AdminState> {
  await requireSuperAdmin();
  const db = await getDb();
  const id = ownerFrom(form);
  const on = form.get("suspend") === "1";
  return run(() => setSuspended(db, id, on, String(form.get("reason") ?? "")), on ? "Account suspended" : "Account restored", ["/admin", `/admin/customers/${id}`]);
}

export async function savePlansAction(_: AdminState, form: FormData): Promise<AdminState> {
  await requireSuperAdmin();
  const db = await getDb();
  const next: Record<string, PlanOverride> = {};
  for (const p of PLAN_LIST) {
    const o: PlanOverride = {};
    for (const f of PLAN_OVERRIDE_FIELDS) {
      const raw = String(form.get(`${p.id}.${f}`) ?? "").trim();
      if (!raw) continue;
      const v = Number(raw);
      if (!Number.isFinite(v) || v < 0 || !Number.isInteger(v)) return { error: `${p.name}: ${f} must be a whole number` };
      if (f === "priceInr" && v < 1) return { error: `${p.name}: price must be at least ₹1` };
      if (v !== planDefaults(p.id)[f]) o[f] = v;
    }
    if (Object.keys(o).length) next[p.id] = o;
  }
  return run(() => setPlanOverrides(db, next), "Plans saved. New checkouts use the new prices; existing subscriptions keep theirs until they change plan.", ["/admin/plans", "/pricing", "/billing"]);
}

/** Opens the app as the customer (support). The admin's own session is kept and restored afterwards. */
export async function impersonateAction(form: FormData) {
  const admin = await requireSuperAdmin();
  const db = await getDb();
  const id = String(form.get("userId") ?? "");
  const [target] = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.id, id));
  if (!target) throw new Error("User not found");
  if (isSuperAdmin(target.email)) throw new Error("You can't view the app as another super admin");
  const jar = await cookies();
  const own = jar.get(SESSION_COOKIE)?.value;
  if (own) jar.set(RETURN_COOKIE, own, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge: 3600 });
  const s = await createSession(db, target.id, { impersonatorId: admin.id, hours: 1 });
  await setSessionCookie(s.token, s.expiresAt);
  jar.delete(WORKSPACE_COOKIE);
  redirect("/");
}

export async function stopImpersonatingAction() {
  const user = await currentUser();
  const db = await getDb();
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (user?.impersonatorId && token) await deleteSession(db, token);
  const back = jar.get(RETURN_COOKIE)?.value;
  jar.delete(RETURN_COOKIE);
  jar.delete(WORKSPACE_COOKIE);
  const admin = back ? await userForSession(db, back) : null;
  if (admin && user?.impersonatorId === admin.id) {
    jar.set(SESSION_COOKIE, back!, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge: 30 * 86400 });
    redirect("/admin");
  }
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}

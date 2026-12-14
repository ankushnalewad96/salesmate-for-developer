"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { clearSessionCookie, requireContext, roleError, SESSION_COOKIE, setSessionCookie, WORKSPACE_COOKIE } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { signDemoToken } from "@/lib/auth/demo-token";
import { AuthError, newGuestId, createGuest, createSession, createClientWorkspace, deleteSession, requireMembership, signIn, signUp } from "@/lib/services/accounts";
import { lastNDays } from "@/lib/dates";
import { syncWorkspace } from "@/lib/services/sync";
import { demoOnly } from "@/lib/setup";
import { assertWithinLimit, PlanLimitError } from "@/lib/services/billing";

const NO_DB = "Accounts aren't available yet because this site has no database connected. Use \"Try the demo\" below, or see /setup.";

export type FormState = { error?: string } | undefined;

const safeNext = (v: FormDataEntryValue | null) => {
  const s = typeof v === "string" ? v : "";
  return s.startsWith("/") && !s.startsWith("//") ? s : "/";
};

export async function signUpAction(_: FormState, form: FormData): Promise<FormState> {
  if (demoOnly()) return { error: NO_DB };
  const db = await getDb();
  try {
    const { user, workspace } = await signUp(db, {
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
      name: String(form.get("name") ?? ""),
      workspaceName: String(form.get("workspace") ?? ""),
    });
    const s = await createSession(db, user.id);
    await setSessionCookie(s.token, s.expiresAt);
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message };
    throw e;
  }
  redirect("/");
}

export async function signInAction(_: FormState, form: FormData): Promise<FormState> {
  if (demoOnly()) return { error: NO_DB };
  const db = await getDb();
  try {
    const user = await signIn(db, String(form.get("email") ?? ""), String(form.get("password") ?? ""));
    const s = await createSession(db, user.id);
    await setSessionCookie(s.token, s.expiresAt);
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message };
    throw e;
  }
  redirect(safeNext(form.get("next")));
}

export async function signOutAction() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) await deleteSession(await getDb(), token);
  await clearSessionCookie();
  redirect("/login");
}

export async function switchWorkspaceAction(form: FormData) {
  const { db, user } = await requireContext();
  const id = String(form.get("workspaceId") ?? "");
  await requireMembership(db, user.id, id);
  (await cookies()).set(WORKSPACE_COOKIE, id, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge: 365 * 86400 });
  redirect("/");
}

/** New client workspace, billed to the current workspace's owner. Owners and admins only. */
export async function createWorkspaceAction(form: FormData) {
  const { db, user, workspace } = await requireContext();
  const denied = roleError(workspace, "admin");
  if (denied) throw new Error(denied);
  const name = String(form.get("name") ?? "").trim() || "New workspace";
  try {
    await assertWithinLimit(db, { workspaceId: workspace.id }, "workspaces");
  } catch (e) {
    if (e instanceof PlanLimitError) redirect(`/billing?notice=${encodeURIComponent(e.message)}`);
    throw e;
  }
  const ws = await createClientWorkspace(db, user.id, workspace.id, name);
  (await cookies()).set(WORKSPACE_COOKIE, ws.id, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge: 365 * 86400 });
  redirect("/stores");
}

export async function demoAction() {
  const db = await getDb();
  const id = newGuestId();
  const { user, workspace } = await createGuest(db, id);
  // 180 days covers every preset range and its comparison period.
  await syncWorkspace(db, workspace.id, undefined, lastNDays(180));
  const expires = new Date(Date.now() + 86_400_000);
  if (demoOnly()) {
    // No shared database: a signed guest id works on every server instance.
    await setSessionCookie(signDemoToken(id), expires);
  } else {
    const s = await createSession(db, user.id);
    await setSessionCookie(s.token, expires);
  }
  redirect("/");
}

import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "../db";
import { lastNDays } from "../dates";
import { ensureGuest, userForSession, workspacesFor } from "../services/accounts";
import { ownerOf, suspensionOf } from "../services/billing";
import { atLeast, ROLE_LABEL, type Role } from "../roles";
import { syncWorkspace } from "../services/sync";
import { demoOnly } from "../setup";
import { verifyDemoToken } from "./demo-token";

export const SESSION_COOKIE = "sa_session";
export const WORKSPACE_COOKIE = "sa_workspace";

export async function setSessionCookie(token: string, expires: Date) {
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export const currentUser = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = await getDb();
  const user = await userForSession(db, token);
  if (user || !demoOnly()) return user;
  // Demo-only hosting: rebuild the visitor's demo account on this instance (see demo-token.ts).
  const guestId = verifyDemoToken(token);
  if (!guestId) return null;
  const { user: guest, workspaceId } = await ensureGuest(db, guestId);
  if (workspaceId) await syncWorkspace(db, workspaceId, undefined, lastNDays(180));
  return { ...guest, impersonatorId: null as string | null };
});

/**
 * The signed-in user and their active workspace. Redirects to /login when signed
 * out. The workspace cookie is only a preference: it is checked against the
 * user's memberships every time.
 */
export const requireContext = cache(async () => {
  const user = await currentUser();
  if (!user) redirect("/login");
  const db = await getDb();
  const list = await workspacesFor(db, user.id);
  if (!list.length) redirect("/login?error=no-workspace");
  const wanted = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  const w = list.find((x) => x.id === wanted) ?? list[0];
  const workspace = { ...w, suspended: await suspensionOf(db, await ownerOf(db, w.id)) };
  return { db, user, workspace, workspaces: list };
});

/** For pages a client (brand) login must not open: stores, clients, team, billing, automation. */
export async function requireStaff() {
  const ctx = await requireContext();
  if (ctx.workspace.role === "client") redirect("/");
  return ctx;
}

/** For API routes: returns null instead of redirecting. */
export async function apiContext() {
  const user = await currentUser();
  if (!user) return null;
  const db = await getDb();
  const list = await workspacesFor(db, user.id);
  const wanted = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  const w = list.find((x) => x.id === wanted) ?? list[0];
  if (!w) return null;
  // A suspended account can't use the API at all.
  if ((await suspensionOf(db, await ownerOf(db, w.id))) != null) return null;
  return { db, user, workspace: { ...w, suspended: null } };
}

export const SUSPENDED_MESSAGE = "This account is suspended. Contact support to restore access.";

/** Message when the workspace's role is below `min` (or the account is suspended), else null. Checked by every action and API route that changes data. */
export function roleError(workspace: { role: string; suspended: string | null }, min: Role): string | null {
  if (workspace.suspended != null) return SUSPENDED_MESSAGE;
  if (atLeast(workspace.role, min)) return null;
  const who = min === "owner" ? "the workspace owner" : min === "admin" ? "an owner or admin" : "a manager, admin or owner";
  return `Your role (${ROLE_LABEL[workspace.role as Role] ?? workspace.role}) can't do this. Ask ${who}.`;
}

/** requireContext plus a role check; throws (shown as an error) when the role is too low. */
export async function requireRole(min: Role) {
  const ctx = await requireContext();
  const err = roleError(ctx.workspace, min);
  if (err) throw new Error(err);
  return ctx;
}

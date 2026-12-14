import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "../db";
import { lastNDays } from "../dates";
import { ensureGuest, ROLE_RANK, userForSession, workspacesFor, type Role } from "../services/accounts";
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
  return guest;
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
  const workspace = list.find((w) => w.id === wanted) ?? list[0];
  return { db, user, workspace, workspaces: list };
});

/** For API routes: returns null instead of redirecting. */
export async function apiContext() {
  const user = await currentUser();
  if (!user) return null;
  const db = await getDb();
  const list = await workspacesFor(db, user.id);
  const wanted = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  const workspace = list.find((w) => w.id === wanted) ?? list[0];
  return workspace ? { db, user, workspace } : null;
}

/** Message when the role is below `min`, else null. */
export function roleError(role: string, min: Role): string | null {
  return (ROLE_RANK[role as Role] ?? 0) >= ROLE_RANK[min] ? null : `Your role (${role}) can't do this. Ask a workspace ${min === "member" ? "member or admin" : "admin"}.`;
}

/** requireContext plus a role check; throws (shown as an error) when the role is too low. */
export async function requireRole(min: Role) {
  const ctx = await requireContext();
  const err = roleError(ctx.workspace.role, min);
  if (err) throw new Error(err);
  return ctx;
}

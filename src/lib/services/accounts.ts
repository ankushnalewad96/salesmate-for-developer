import { and, eq, gt, inArray, like, lt } from "drizzle-orm";
import { hashPassword, randomToken, sha256, verifyPassword } from "../crypto";
import type { DB } from "../db";
import { sampleBrandAnalytics } from "../connectors/sample-data";
import { invites, memberships, reportFiles, sessions, stores, users, workspaces } from "../db/schema";
import { MARKETPLACES } from "../types";
import type { AssignableRole } from "../roles";
import { seedDefaultRules } from "./rules";

export const SESSION_DAYS = 30;

export class AuthError extends Error {}

export function normaliseEmail(email: string) {
  return email.trim().toLowerCase();
}

const STORE_NAMES = { amazon: "Amazon.in", flipkart: "Flipkart", meesho: "Meesho" } as const;

/**
 * Creates a workspace with one store per marketplace (not connected, so it starts
 * empty) and the default rules. Demo workspaces get sample data instead.
 */
export async function createWorkspace(db: DB, userId: string, name: string, opts: { demo?: boolean } = {}) {
  const [ws] = await db.insert(workspaces).values({ name, ownerId: userId }).returning();
  await db.insert(memberships).values({ workspaceId: ws.id, userId, role: "owner" });
  const singleTenant = process.env.SINGLE_TENANT === "true";
  await db.insert(stores).values(
    MARKETPLACES.map((m) => ({
      workspaceId: ws.id,
      marketplace: m,
      name: STORE_NAMES[m],
      // In single-tenant self-hosting, marketplaces configured through env vars are used directly.
      source: opts.demo ? ("sample" as const) : singleTenant ? ("env" as const) : ("none" as const),
    })),
  );
  await seedDefaultRules(db, ws.id);
  if (opts.demo) await seedSampleBrandAnalytics(db, ws.id);
  return ws;
}

export async function signUp(db: DB, input: { email: string; password: string; name?: string; workspaceName?: string }) {
  const email = normaliseEmail(input.email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new AuthError("Enter a valid email address");
  if (input.password.length < 8) throw new AuthError("Password must be at least 8 characters");
  if (process.env.ALLOW_SIGNUPS === "false") {
    const any = await db.select({ id: users.id }).from(users).limit(1);
    if (any.length) throw new AuthError("Sign-ups are closed on this server. Ask an existing user to add you.");
  }
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (existing.length) throw new AuthError("An account with this email already exists");
  const [user] = await db
    .insert(users)
    .values({ email, name: input.name?.trim() ?? "", passwordHash: await hashPassword(input.password) })
    .returning();
  // People invited to a team (a manager, analyst or a brand's client login) join those workspaces
  // instead of getting an empty workspace of their own.
  const joined = await acceptInvites(db, user.id, email);
  if (joined) {
    const [first] = await db
      .select({ ws: workspaces })
      .from(memberships)
      .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
      .where(eq(memberships.userId, user.id))
      .orderBy(workspaces.createdAt)
      .limit(1);
    if (first) return { user, workspace: first.ws };
  }
  const ws = await createWorkspace(db, user.id, input.workspaceName?.trim() || "My store");
  return { user, workspace: ws };
}

// Simple per-email throttle against password guessing (per server instance).
const failures = new Map<string, { count: number; until: number }>();

export async function signIn(db: DB, emailRaw: string, password: string) {
  const email = normaliseEmail(emailRaw);
  const f = failures.get(email);
  if (f && f.count >= 10 && f.until > Date.now()) throw new AuthError("Too many attempts. Try again in 15 minutes.");
  const [user] = await db.select().from(users).where(eq(users.email, email));
  // Hash anyway when the user doesn't exist so timing doesn't reveal which emails are registered.
  const ok = user ? await verifyPassword(password, user.passwordHash) : (await hashPassword(password), false);
  if (!ok) {
    const cur = failures.get(email);
    failures.set(email, { count: (cur && cur.until > Date.now() ? cur.count : 0) + 1, until: Date.now() + 15 * 60_000 });
    throw new AuthError("Wrong email or password");
  }
  failures.delete(email);
  await acceptInvites(db, user.id, email);
  return user;
}

export async function createSession(db: DB, userId: string, opts: { impersonatorId?: string; hours?: number } = {}): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + (opts.hours ? opts.hours * 3_600_000 : SESSION_DAYS * 86_400_000));
  await db.insert(sessions).values({ id: sha256(token), userId, expiresAt, impersonatorId: opts.impersonatorId ?? null });
  return { token, expiresAt };
}

export async function userForSession(db: DB, token: string | undefined) {
  if (!token) return null;
  const rows = await db
    .select({ id: users.id, email: users.email, name: users.name, impersonatorId: sessions.impersonatorId })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, sha256(token)), gt(sessions.expiresAt, new Date())));
  return rows[0] ?? null;
}

export async function deleteSession(db: DB, token: string) {
  await db.delete(sessions).where(eq(sessions.id, sha256(token)));
}

export async function workspacesFor(db: DB, userId: string) {
  return db
    .select({ id: workspaces.id, name: workspaces.name, role: memberships.role })
    .from(memberships)
    .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
    .where(eq(memberships.userId, userId))
    .orderBy(workspaces.createdAt);
}

/** Throws unless the user belongs to the workspace. Every data access goes through this. */
export async function requireMembership(db: DB, userId: string, workspaceId: string) {
  const [m] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.workspaceId, workspaceId)));
  if (!m) throw new AuthError("Not a member of this workspace");
  return m;
}

export { ROLE_RANK, type Role } from "../roles";

/** Adds an existing user to the workspace, or records an invite that is accepted when they sign up. */
export async function addMember(db: DB, workspaceId: string, emailRaw: string, role: AssignableRole = "member", invitedBy?: string): Promise<"added" | "invited"> {
  const email = normaliseEmail(emailRaw);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new AuthError("Enter a valid email address");
  const [user] = await db.select().from(users).where(eq(users.email, email));
  if (user) {
    const [existing] = await db.select().from(memberships).where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, user.id)));
    if (existing) throw new AuthError("They're already a member of this workspace");
    await db.insert(memberships).values({ workspaceId, userId: user.id, role });
    return "added";
  }
  await db.insert(invites).values({ workspaceId, email, role, invitedBy }).onConflictDoUpdate({ target: [invites.workspaceId, invites.email], set: { role } });
  return "invited";
}

/** Turns pending invites for this email into memberships. */
export async function acceptInvites(db: DB, userId: string, email: string) {
  const pending = await db.select().from(invites).where(eq(invites.email, normaliseEmail(email)));
  for (const inv of pending) {
    await db.insert(memberships).values({ workspaceId: inv.workspaceId, userId, role: inv.role }).onConflictDoNothing();
    await db.delete(invites).where(eq(invites.id, inv.id));
  }
  return pending.length;
}

export async function setMemberRole(db: DB, workspaceId: string, userId: string, role: AssignableRole) {
  const m = await requireMembership(db, userId, workspaceId);
  if (m.role === "owner") throw new AuthError("The owner's role can't be changed");
  await db.update(memberships).set({ role }).where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)));
}

export async function removeMember(db: DB, workspaceId: string, userId: string) {
  const m = await requireMembership(db, userId, workspaceId);
  if (m.role === "owner") throw new AuthError("The owner can't be removed");
  await db.delete(memberships).where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, userId)));
}

export async function cancelInvite(db: DB, workspaceId: string, inviteId: string) {
  await db.delete(invites).where(and(eq(invites.workspaceId, workspaceId), eq(invites.id, inviteId)));
}

export const GUEST_DOMAIN = "guest.invalid";

/** A throwaway account so visitors can explore with sample data; removed after a day by the scheduler. */
export const newGuestId = () => randomToken().slice(0, 12).toLowerCase().replace(/[^a-z0-9]/g, "x");

export async function createGuest(db: DB, id = newGuestId()) {
  const [user] = await db
    .insert(users)
    .values({ email: `demo-${id}@${GUEST_DOMAIN}`, name: "Demo visitor", passwordHash: await hashPassword(randomToken()) })
    .returning();
  const workspace = await createWorkspace(db, user.id, "Demo store", { demo: true });
  return { user, workspace };
}

/** The demo account for a guest id, created (with an empty demo workspace) when this database doesn't have it yet. */
export async function ensureGuest(db: DB, id: string) {
  const [user] = await db.select({ id: users.id, email: users.email, name: users.name }).from(users).where(eq(users.email, `demo-${id}@${GUEST_DOMAIN}`));
  if (user) return { user, workspaceId: null as string | null };
  try {
    const g = await createGuest(db, id);
    return { user: { id: g.user.id, email: g.user.email, name: g.user.name }, workspaceId: g.workspace.id as string | null };
  } catch (e) {
    // Two requests rebuilding the same guest at once: the other one won.
    const [again] = await db.select({ id: users.id, email: users.email, name: users.name }).from(users).where(eq(users.email, `demo-${id}@${GUEST_DOMAIN}`));
    if (again) return { user: again, workspaceId: null as string | null };
    throw e;
  }
}

export async function deleteExpiredGuests(db: DB, maxAgeHours = 24) {
  const old = await db
    .select({ id: users.id })
    .from(users)
    .where(and(like(users.email, `%@${GUEST_DOMAIN}`), lt(users.createdAt, new Date(Date.now() - maxAgeHours * 3_600_000))));
  if (!old.length) return 0;
  const ids = old.map((u) => u.id);
  const ws = await db.select({ id: memberships.workspaceId }).from(memberships).where(inArray(memberships.userId, ids));
  if (ws.length) await db.delete(workspaces).where(inArray(workspaces.id, ws.map((w) => w.id)));
  await db.delete(users).where(inArray(users.id, ids));
  return ids.length;
}

/** Four weeks of sample Search Query / Search Catalog Performance reports on the demo's Amazon store. */
async function seedSampleBrandAnalytics(db: DB, workspaceId: string) {
  const [amazon] = await db.select({ id: stores.id }).from(stores).where(and(eq(stores.workspaceId, workspaceId), eq(stores.marketplace, "amazon")));
  if (!amazon) return;
  // Brand Analytics weeks run Sunday to Saturday; use the last four complete weeks.
  const today = new Date();
  const lastSat = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - ((today.getUTCDay() + 1) % 7 || 7)));
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const rows = [];
  for (let w = 3; w >= 0; w--) {
    const to = new Date(lastSat.getTime() - w * 7 * 86_400_000);
    const week = { from: iso(new Date(to.getTime() - 6 * 86_400_000)), to: iso(to) };
    const { sqp, scp } = sampleBrandAnalytics(week);
    const meta = { ...week, scope: "Demo brand" };
    rows.push(
      { storeId: amazon.id, kind: "amazon_sqp", name: `Sample_Search_Query_Performance_${week.to}.csv`, content: sqp, meta },
      { storeId: amazon.id, kind: "amazon_scp", name: `Sample_Search_Catalog_Performance_${week.to}.csv`, content: scp, meta },
    );
  }
  await db.insert(reportFiles).values(rows);
}

/** Workspaces billed to this owner: the agency's own workspace plus its clients. */
export async function ownedWorkspaceIds(db: DB, ownerId: string): Promise<string[]> {
  return (await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.ownerId, ownerId))).map((w) => w.id);
}

/**
 * A new client workspace under the same billing owner as `fromWorkspaceId`. The owner
 * owns it; the person creating it (if not the owner) and every agency-wide admin get admin.
 */
export async function createClientWorkspace(db: DB, actorId: string, fromWorkspaceId: string, name: string) {
  const [from] = await db.select({ ownerId: workspaces.ownerId }).from(workspaces).where(eq(workspaces.id, fromWorkspaceId));
  const ownerId = from?.ownerId ?? actorId;
  const ws = await createWorkspace(db, ownerId, name);
  const agencyIds = await ownedWorkspaceIds(db, ownerId);
  const admins = await db
    .selectDistinct({ userId: memberships.userId })
    .from(memberships)
    .where(and(inArray(memberships.workspaceId, agencyIds), eq(memberships.role, "admin")));
  const ids = new Set(admins.map((a) => a.userId));
  if (actorId !== ownerId) ids.add(actorId);
  ids.delete(ownerId);
  if (ids.size) await db.insert(memberships).values([...ids].map((userId) => ({ workspaceId: ws.id, userId, role: "admin" as const }))).onConflictDoNothing();
  return ws;
}

/** Deletes a workspace and all its data. Only its owner may, and never their last workspace. */
export async function deleteWorkspace(db: DB, userId: string, workspaceId: string) {
  const m = await requireMembership(db, userId, workspaceId);
  if (m.role !== "owner") throw new AuthError("Only the workspace owner can delete it");
  const mine = await db.select({ id: memberships.workspaceId }).from(memberships).where(eq(memberships.userId, userId));
  if (mine.length <= 1) throw new AuthError("This is your only workspace, so it can't be deleted");
  await db.delete(workspaces).where(eq(workspaces.id, workspaceId));
}

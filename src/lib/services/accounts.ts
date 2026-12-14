import { and, eq, gt, inArray, like, lt } from "drizzle-orm";
import { hashPassword, randomToken, sha256, verifyPassword } from "../crypto";
import type { DB } from "../db";
import { memberships, sessions, stores, users, workspaces } from "../db/schema";
import { MARKETPLACES } from "../types";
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
  const [ws] = await db.insert(workspaces).values({ name }).returning();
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
  return user;
}

export async function createSession(db: DB, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(sessions).values({ id: sha256(token), userId, expiresAt });
  return { token, expiresAt };
}

export async function userForSession(db: DB, token: string | undefined) {
  if (!token) return null;
  const rows = await db
    .select({ id: users.id, email: users.email, name: users.name })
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

export async function addMember(db: DB, workspaceId: string, emailRaw: string) {
  const [user] = await db.select().from(users).where(eq(users.email, normaliseEmail(emailRaw)));
  if (!user) throw new AuthError("No account with that email. Ask them to sign up first.");
  await db.insert(memberships).values({ workspaceId, userId: user.id, role: "member" }).onConflictDoNothing();
}

export const GUEST_DOMAIN = "guest.invalid";

/** A throwaway account so visitors can explore with sample data; removed after a day by the scheduler. */
export async function createGuest(db: DB) {
  const id = randomToken().slice(0, 12).toLowerCase().replace(/[^a-z0-9]/g, "x");
  const [user] = await db
    .insert(users)
    .values({ email: `demo-${id}@${GUEST_DOMAIN}`, name: "Demo visitor", passwordHash: await hashPassword(randomToken()) })
    .returning();
  const workspace = await createWorkspace(db, user.id, "Demo store", { demo: true });
  return { user, workspace };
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

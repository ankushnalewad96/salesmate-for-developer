import { and, asc, eq } from "drizzle-orm";
import type { DB } from "../db";
import { savedViews } from "../db/schema";

/** Filters worth keeping in a saved view; paging and one-off UI state are dropped. */
const KEEP = new Set(["mp", "days", "from", "to", "tag", "q", "v", "kind", "target", "g", "metric", "sort", "dir", "view", "period", "scope"]);

export function cleanQuery(query: string) {
  const sp = new URLSearchParams(query.replace(/^\?/, ""));
  const out = new URLSearchParams();
  for (const [k, v] of sp) if (KEEP.has(k) && v) out.set(k, v.slice(0, 200));
  return out.toString();
}

export const cleanPath = (path: string) => (/^\/[a-z0-9\-/]*$/i.test(path) && !path.startsWith("//") ? path.slice(0, 100) : "/");

export async function listViews(db: DB, workspaceId: string, userId: string, path?: string) {
  const where = path ? and(eq(savedViews.workspaceId, workspaceId), eq(savedViews.userId, userId), eq(savedViews.path, path)) : and(eq(savedViews.workspaceId, workspaceId), eq(savedViews.userId, userId));
  return db.select().from(savedViews).where(where).orderBy(asc(savedViews.name));
}

export async function saveView(db: DB, workspaceId: string, userId: string, name: string, path: string, query: string) {
  const n = name.trim().slice(0, 40);
  if (!n) throw new Error("Name the view, for example “Amazon last 7 days”");
  const p = cleanPath(path);
  const existing = await listViews(db, workspaceId, userId, p);
  if (existing.length >= 30) throw new Error("You can keep up to 30 saved views per page");
  const same = existing.find((v) => v.name.toLowerCase() === n.toLowerCase());
  if (same) {
    await db.update(savedViews).set({ query: cleanQuery(query) }).where(eq(savedViews.id, same.id));
    return;
  }
  await db.insert(savedViews).values({ workspaceId, userId, name: n, path: p, query: cleanQuery(query) });
}

export async function deleteView(db: DB, workspaceId: string, userId: string, id: string) {
  await db.delete(savedViews).where(and(eq(savedViews.id, id), eq(savedViews.workspaceId, workspaceId), eq(savedViews.userId, userId)));
}

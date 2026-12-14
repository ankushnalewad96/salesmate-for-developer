import { eq } from "drizzle-orm";
import { stores } from "../db/schema";
import type { DB } from "../db";
import { deleteExpiredGuests } from "./accounts";
import { entitlementsForWorkspace } from "./billing";
import { runAutoRules } from "./automation";
import { sendDueReports } from "./email-reports";
import { staleStores, syncStore, type SyncResult } from "./sync";

/**
 * One scheduled tick: sync stores that are due (oldest first) until the time
 * budget runs out, then run auto-apply rules for workspaces whose data changed.
 */
export async function runScheduledTick(db: DB, { budgetMs = 240_000, staleHours = 5 } = {}) {
  const started = Date.now();
  const guestsRemoved = await deleteExpiredGuests(db).catch(() => 0);
  const due = await staleStores(db, staleHours);
  const results: SyncResult[] = [];
  const workspaces = new Set<string>();
  const activeWs = new Map<string, boolean>();
  for (const s of due) {
    if (Date.now() - started > budgetMs) break;
    // Don't sync accounts whose trial or subscription has lapsed.
    if (!activeWs.has(s.workspaceId)) activeWs.set(s.workspaceId, (await entitlementsForWorkspace(db, s.workspaceId)).active);
    if (!activeWs.get(s.workspaceId)) {
      // Move it to the back of the queue so lapsed accounts don't crowd out active ones.
      await db.update(stores).set({ lastSyncAt: new Date(), lastSyncStatus: "paused", lastSyncError: "Syncing is paused because the plan isn't active" }).where(eq(stores.id, s.id));
      continue;
    }
    const r = await syncStore(db, s);
    results.push(r);
    if (r.status === "ok") workspaces.add(s.workspaceId);
  }
  let actions = 0;
  for (const ws of workspaces) {
    if (Date.now() - started > budgetMs) break;
    actions += await runAutoRules(db, ws).catch(() => 0);
  }
  const reportsSent = Date.now() - started < budgetMs ? await sendDueReports(db).catch(() => 0) : 0;
  return { synced: results.filter((r) => r.status === "ok").length, failed: results.filter((r) => r.status === "error").length, remaining: due.length - results.length, actions, guestsRemoved, reportsSent };
}

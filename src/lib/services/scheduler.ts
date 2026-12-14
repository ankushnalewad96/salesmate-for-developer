import type { DB } from "../db";
import { deleteExpiredGuests } from "./accounts";
import { runAutoRules } from "./automation";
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
  for (const s of due) {
    if (Date.now() - started > budgetMs) break;
    const r = await syncStore(db, s);
    results.push(r);
    if (r.status === "ok") workspaces.add(s.workspaceId);
  }
  let actions = 0;
  for (const ws of workspaces) {
    if (Date.now() - started > budgetMs) break;
    actions += await runAutoRules(db, ws).catch(() => 0);
  }
  return { synced: results.filter((r) => r.status === "ok").length, failed: results.filter((r) => r.status === "error").length, remaining: due.length - results.length, actions, guestsRemoved };
}

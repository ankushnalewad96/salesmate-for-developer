import { hasFeature } from "./billing";
import { and, eq } from "drizzle-orm";
import { lastNDays } from "../dates";
import type { DB } from "../db";
import { campaigns, keywords, stores } from "../db/schema";
import { evaluateRule } from "../rules";
import type { ActionLogEntry, MarketplaceId, ProposedAction } from "../types";
import { loadWorkspaceDataset } from "./dataset";
import { listRules, logActions, type StoredRule } from "./rules";
import { connectorForStore } from "./stores";

export async function previewRule(db: DB, workspaceId: string, rule: StoredRule, marketplaces?: MarketplaceId[]) {
  const d = await loadWorkspaceDataset(db, workspaceId, lastNDays(rule.lookbackDays), marketplaces);
  return evaluateRule(rule, d);
}

/** Evaluates a rule on the workspace's data, sends changes to each marketplace, logs every outcome. */
export async function applyRule(db: DB, workspaceId: string, ruleId: string, opts: { trigger?: "manual" | "scheduled"; marketplaces?: MarketplaceId[] } = {}): Promise<ActionLogEntry[]> {
  const rule = (await listRules(db, workspaceId)).find((r) => r.id === ruleId);
  if (!rule) throw new Error("Rule not found");
  const actions = await previewRule(db, workspaceId, rule, opts.marketplaces);
  const wsStores = await db.select().from(stores).where(eq(stores.workspaceId, workspaceId));
  const byMp = new Map<MarketplaceId, ProposedAction[]>();
  for (const a of actions) byMp.set(a.marketplace, [...(byMp.get(a.marketplace) ?? []), a]);
  const results: ActionLogEntry[] = [];
  for (const [mp, list] of byMp) {
    const store = wsStores.find((s) => s.marketplace === mp);
    if (!store) continue;
    try {
      const res = await connectorForStore(db, store).applyActions(list);
      results.push(...res);
      await mirrorApplied(db, store.id, res);
    } catch (e) {
      const appliedAt = new Date().toISOString();
      results.push(...list.map((a) => ({ ...a, appliedAt, status: "failed" as const, message: (e as Error).message })));
    }
  }
  await logActions(db, workspaceId, rule.name, results, opts.trigger ?? "manual");
  return results;
}

/** Reflect changes the marketplace accepted in our copy, so previews don't repeat them before the next sync. */
async function mirrorApplied(db: DB, storeId: string, entries: ActionLogEntry[]) {
  for (const e of entries) {
    if (e.status !== "applied") continue;
    if (e.entityType === "keyword" && e.action === "set_bid") await db.update(keywords).set({ bid: Number(e.to) }).where(and(eq(keywords.storeId, storeId), eq(keywords.id, e.entityId)));
    if (e.entityType === "keyword" && e.action === "pause") await db.update(keywords).set({ state: "paused" }).where(and(eq(keywords.storeId, storeId), eq(keywords.id, e.entityId)));
    if (e.entityType === "campaign" && e.action === "pause") await db.update(campaigns).set({ state: "paused" }).where(and(eq(campaigns.storeId, storeId), eq(campaigns.id, e.entityId)));
    if (e.entityType === "campaign" && e.action === "set_budget") await db.update(campaigns).set({ dailyBudget: Number(e.to) }).where(and(eq(campaigns.storeId, storeId), eq(campaigns.id, e.entityId)));
  }
}

export async function runAutoRules(db: DB, workspaceId: string) {
  // Automatic rules are a paid feature; on other plans rules are applied by hand.
  if (!(await hasFeature(db, workspaceId, "autoRules"))) return 0;
  const rules = (await listRules(db, workspaceId)).filter((r) => r.enabled && r.autoApply);
  let applied = 0;
  for (const r of rules) applied += (await applyRule(db, workspaceId, r.id, { trigger: "scheduled" })).length;
  return applied;
}

import { hasFeature } from "./billing";
import { and, eq } from "drizzle-orm";
import { lastNDays } from "../dates";
import type { DB } from "../db";
import { campaigns, keywords, stores } from "../db/schema";
import { evaluateRule, protectedTerms } from "../rules";
import { groupAds } from "../kpi";
import type { ActionLogEntry, MarketplaceId, ProposedAction } from "../types";
import { loadWorkspaceDataset } from "./dataset";
import { listRules, logActions, type StoredRule } from "./rules";
import { connectorForStore } from "./stores";

export async function previewRule(db: DB, workspaceId: string, rule: StoredRule, marketplaces?: MarketplaceId[]) {
  const d = await loadWorkspaceDataset(db, workspaceId, lastNDays(rule.lookbackDays), marketplaces);
  // Whitelist rules shield their terms from every other rule.
  const protect = protectedTerms(await listRules(db, workspaceId), d);
  return evaluateRule(rule, d, protect);
}

/** Evaluates a rule on the workspace's data, sends changes to each marketplace, logs every outcome. */
export async function applyRule(
  db: DB,
  workspaceId: string,
  ruleId: string,
  opts: { trigger?: "manual" | "scheduled"; marketplaces?: MarketplaceId[]; /** Apply only these entity ids (one recommendation) */ only?: string[] } = {},
): Promise<ActionLogEntry[]> {
  const rule = (await listRules(db, workspaceId)).find((r) => r.id === ruleId);
  if (!rule) throw new Error("Rule not found");
  let actions = await previewRule(db, workspaceId, rule, opts.marketplaces);
  if (opts.only) actions = actions.filter((a) => opts.only!.includes(a.entityId));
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
    if (e.entityType === "campaign" && e.action === "enable") await db.update(campaigns).set({ state: "enabled" }).where(and(eq(campaigns.storeId, storeId), eq(campaigns.id, e.entityId)));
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


export interface Recommendation {
  rule: StoredRule;
  action: ProposedAction;
  /** Estimated rupees per month: spend saved or ad sales gained */
  impact: number;
  kind: "save" | "grow" | "protect";
  summary: string;
}

/**
 * AI recommendations: every change the enabled rules would make, ranked by estimated
 * monthly impact in rupees. Saving = spend that stops; growth = extra ad sales expected.
 */
export async function recommendations(db: DB, workspaceId: string): Promise<Recommendation[]> {
  const rules = (await listRules(db, workspaceId)).filter((r) => r.enabled);
  const out: Recommendation[] = [];
  for (const rule of rules) {
    const d = await loadWorkspaceDataset(db, workspaceId, lastNDays(rule.lookbackDays));
    const scale = 30 / Math.max(1, rule.lookbackDays);
    const protect = protectedTerms(await listRules(db, workspaceId), d);
    const byKw = groupAds(d.ads, (a) => a.keywordId);
    const byCamp = groupAds(d.ads, (a) => a.campaignId);
    const byNeg = groupAds(d.ads, (a): string => `${a.campaignId}:${a.searchTerm}`);
    const byTerm = groupAds(d.ads, (a): string => `${a.marketplace}:${a.searchTerm}`);
    for (const a of evaluateRule(rule, d, protect)) {
      const m = a.entityType === "keyword" ? byKw.get(a.entityId) : a.entityType === "campaign" ? byCamp.get(a.entityId) : a.entityType === "negative_keyword" ? byNeg.get(a.entityId) : byTerm.get(a.entityId);
      const spend = (m?.spend ?? 0) * scale;
      const sales = (m?.adSales ?? 0) * scale;
      const change = typeof a.from === "number" && typeof a.to === "number" && a.from > 0 ? (a.to - a.from) / a.from : 0;
      let impact = 0;
      let kind: Recommendation["kind"] = "save";
      let summary = "";
      if (a.action === "pause" || a.action === "add_negative") {
        impact = spend;
        summary = `Stops about ₹${Math.round(spend).toLocaleString("en-IN")} a month of spend`;
      } else if (a.action === "enable" || a.action === "create_keyword") {
        kind = "grow";
        // A new exact keyword usually captures a share of the term's sales at a lower cost.
        impact = a.action === "create_keyword" ? sales * 0.2 : sales;
        summary = `Could add about ₹${Math.round(impact).toLocaleString("en-IN")} a month in ad sales`;
      } else if (change < 0) {
        impact = spend * -change;
        summary = `Saves about ₹${Math.round(impact).toLocaleString("en-IN")} a month`;
      } else {
        kind = "grow";
        impact = sales * change;
        summary = `Could add about ₹${Math.round(impact).toLocaleString("en-IN")} a month in ad sales`;
      }
      out.push({ rule, action: a, impact, kind, summary });
    }
  }
  return out.sort((x, y) => y.impact - x.impact);
}

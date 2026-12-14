import { and, asc, desc, eq } from "drizzle-orm";
import type { DB } from "../db";
import { actionLog, rules as rulesTable } from "../db/schema";
import { DEFAULT_RULES, type Rule } from "../rules";
import type { ActionLogEntry, MarketplaceId } from "../types";

export type StoredRule = Rule & { autoApply: boolean; lookbackDays: number };

export async function seedDefaultRules(db: DB, workspaceId: string) {
  await db.insert(rulesTable).values(
    DEFAULT_RULES.map((r, i) => ({
      workspaceId,
      name: r.name,
      type: r.type,
      enabled: r.enabled,
      autoApply: false,
      marketplaces: r.marketplaces,
      params: r.params as Record<string, number>,
      sortOrder: i,
    })),
  );
}

export async function listRules(db: DB, workspaceId: string): Promise<StoredRule[]> {
  let rows = await db.select().from(rulesTable).where(eq(rulesTable.workspaceId, workspaceId)).orderBy(asc(rulesTable.sortOrder), asc(rulesTable.createdAt));
  // Workspaces created before a rule type existed get it added (preview only until someone applies it).
  const missing = DEFAULT_RULES.map((r, i) => ({ r, i })).filter(({ r }) => !rows.some((x) => x.type === r.type));
  if (rows.length && missing.length) {
    await db.insert(rulesTable).values(
      missing.map(({ r, i }) => ({ workspaceId, name: r.name, type: r.type, enabled: r.enabled, autoApply: false, marketplaces: r.marketplaces, params: r.params as Record<string, number>, sortOrder: i })),
    );
    rows = await db.select().from(rulesTable).where(eq(rulesTable.workspaceId, workspaceId)).orderBy(asc(rulesTable.sortOrder), asc(rulesTable.createdAt));
  }
  return rows.map(
    (r) =>
      ({
        id: r.id,
        name: r.name,
        type: r.type,
        enabled: r.enabled,
        autoApply: r.autoApply,
        lookbackDays: r.lookbackDays,
        marketplaces: r.marketplaces as MarketplaceId[],
        params: r.params,
      }) as StoredRule,
  );
}

export async function updateRule(
  db: DB,
  workspaceId: string,
  ruleId: string,
  patch: { enabled?: boolean; autoApply?: boolean; params?: Record<string, number>; marketplaces?: MarketplaceId[]; lookbackDays?: number; name?: string },
) {
  const [existing] = await db.select().from(rulesTable).where(and(eq(rulesTable.id, ruleId), eq(rulesTable.workspaceId, workspaceId)));
  if (!existing) throw new Error("Rule not found");
  // Only keep known numeric params for the rule type.
  const params = patch.params
    ? Object.fromEntries(Object.keys(existing.params).map((k) => [k, Number.isFinite(patch.params![k]) ? patch.params![k] : existing.params[k]]))
    : undefined;
  await db
    .update(rulesTable)
    .set({ ...patch, ...(params ? { params } : {}) })
    .where(and(eq(rulesTable.id, ruleId), eq(rulesTable.workspaceId, workspaceId)));
}

export async function logActions(db: DB, workspaceId: string, ruleName: string, entries: ActionLogEntry[], trigger: "manual" | "scheduled") {
  if (!entries.length) return;
  await db.insert(actionLog).values(
    entries.map((e) => ({
      workspaceId,
      ruleId: e.ruleId,
      ruleName,
      marketplace: e.marketplace,
      entityType: e.entityType,
      entityId: e.entityId,
      entityName: e.entityName,
      action: e.action,
      fromValue: e.from == null ? null : String(e.from),
      toValue: e.to == null ? null : String(e.to),
      reason: e.reason,
      status: e.status,
      message: e.message ?? null,
      trigger,
      appliedAt: new Date(e.appliedAt),
    })),
  );
}

export async function recentActions(db: DB, workspaceId: string, limit = 50) {
  return db.select().from(actionLog).where(eq(actionLog.workspaceId, workspaceId)).orderBy(desc(actionLog.appliedAt), desc(actionLog.id)).limit(limit);
}

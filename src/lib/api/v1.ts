/**
 * The public API's operations. Each one takes plain parameters and returns JSON, so the
 * REST routes (/api/v1/...) and the MCP endpoint (/api/v1/mcp) share exactly the same code.
 */
import type { DB } from "../db";
import { parseFilters } from "../filters";
import { computeKpis, dailySeries, kpisByMarketplace, productRows, type AdMetrics } from "../kpi";
import { campaignReport, pairsReport, searchTermReport } from "../reports";
import { applyRule, recommendations } from "../services/automation";
import { loadWorkspaceDataset } from "../services/dataset";
import { listRules } from "../services/rules";

export type Params = Record<string, string | undefined>;
type Ctx = { db: DB; workspaceId: string };

const round = (n: number | null, dp = 2) => (n == null ? null : Math.round(n * 10 ** dp) / 10 ** dp);
const metrics = (m: AdMetrics) => ({
  impressions: m.impressions,
  clicks: m.clicks,
  spend: round(m.spend),
  adSales: round(m.adSales),
  adOrders: m.adOrders,
  ctr: round(m.ctr, 4),
  cpc: round(m.cpc),
  cvr: round(m.cvr, 4),
  acos: round(m.acos, 4),
  roas: round(m.roas),
});
const limitOf = (p: Params, max = 1000) => Math.min(max, Math.max(1, Number(p.limit) || 100));

async function datasets(ctx: Ctx, p: Params) {
  const f = parseFilters(p);
  const [cur, prev] = await Promise.all([
    loadWorkspaceDataset(ctx.db, ctx.workspaceId, f.range, f.marketplaces),
    loadWorkspaceDataset(ctx.db, ctx.workspaceId, f.compare, f.marketplaces),
  ]);
  return { f, cur, prev };
}

export interface Operation {
  name: string;
  method: "GET" | "POST";
  path: string;
  scope: "read" | "write";
  description: string;
  params: Record<string, string>;
  run: (ctx: Ctx, p: Params) => Promise<unknown>;
}

const FILTERS = {
  days: "Last N days: 7, 14, 30, 60, 90 or 180 (default 30)",
  from: "Start date YYYY-MM-DD (with to; overrides days)",
  to: "End date YYYY-MM-DD",
  mp: "Comma-separated marketplaces: amazon, flipkart, meesho (default all)",
};
const LIST = { ...FILTERS, q: "Text search", limit: "Rows to return, 1–1000 (default 100)" };

export const OPERATIONS: Operation[] = [
  {
    name: "get_kpis",
    method: "GET",
    path: "/kpis",
    scope: "read",
    description: "Headline KPIs (revenue, orders, units, ad spend, ad sales, ACoS, TACoS, ROAS, profit) for a period, the previous period, per marketplace and per day.",
    params: FILTERS,
    async run(ctx, p) {
      const { f, cur, prev } = await datasets(ctx, p);
      return { range: f.range, marketplaces: f.marketplaces, kpis: computeKpis(cur), previous: computeKpis(prev), byMarketplace: kpisByMarketplace(cur), daily: dailySeries(cur) };
    },
  },
  {
    name: "list_campaigns",
    method: "GET",
    path: "/campaigns",
    scope: "read",
    description: "Ad campaigns with budget, state and performance, highest spend first.",
    params: LIST,
    async run(ctx, p) {
      const { f, cur, prev } = await datasets(ctx, p);
      const rows = campaignReport(cur, prev, f.q).slice(0, limitOf(p));
      return { range: f.range, campaigns: rows.map((r) => ({ id: r.c.id, name: r.c.name, marketplace: r.c.marketplace, state: r.c.state, dailyBudget: r.c.dailyBudget, ...metrics(r.m), previous: r.prev ? metrics(r.prev) : null })) };
    },
  },
  {
    name: "list_search_terms",
    method: "GET",
    path: "/search-terms",
    scope: "read",
    description: "Customer search terms that triggered your ads, with performance and a signal (Wasted spend / Winner).",
    params: LIST,
    async run(ctx, p) {
      const { f, cur, prev } = await datasets(ctx, p);
      const rows = searchTermReport(cur, prev, f.q).slice(0, limitOf(p));
      return { range: f.range, searchTerms: rows.map((r) => ({ term: r.term, marketplace: r.mp, signal: r.signal, ...metrics(r.m) })) };
    },
  },
  {
    name: "list_products",
    method: "GET",
    path: "/products",
    scope: "read",
    description: "Products with sales, ad and profit KPIs, stock on hand and days of stock cover.",
    params: LIST,
    async run(ctx, p) {
      const { f, cur } = await datasets(ctx, p);
      const q = f.q.toLowerCase();
      const rows = productRows(cur)
        .filter((r) => !q || r.product.title.toLowerCase().includes(q) || r.product.sku.toLowerCase().includes(q))
        .sort((a, b) => b.kpis.revenue - a.kpis.revenue)
        .slice(0, limitOf(p));
      return {
        range: f.range,
        products: rows.map((r) => ({ sku: r.product.sku, listingId: r.product.listingId, title: r.product.title, marketplace: r.product.marketplace, stock: r.product.stock, daysOfCover: round(r.daysOfCover, 1), kpis: r.kpis })),
      };
    },
  },
  {
    name: "list_pairs",
    method: "GET",
    path: "/pairs",
    scope: "read",
    description: "Product × search-term pairs judged good (scale), bad (negate) or watch, against a target ACoS.",
    params: { ...LIST, verdict: "good, bad or watch (default all)", target: "Target ACoS in percent (default 25)" },
    async run(ctx, p) {
      const { f, cur, prev } = await datasets(ctx, p);
      const target = Math.min(200, Math.max(1, Number(p.target) || 25)) / 100;
      let rows = pairsReport(cur, prev, f.q, target);
      if (p.verdict === "good" || p.verdict === "bad" || p.verdict === "watch") rows = rows.filter((r) => r.verdict === p.verdict);
      return { range: f.range, targetAcos: target, pairs: rows.slice(0, limitOf(p)).map((r) => ({ sku: r.sku, listingId: r.asin, title: r.title, term: r.term, marketplace: r.mp, verdict: r.verdict, reason: r.reason, campaigns: r.campaigns, ...metrics(r.m) })) };
    },
  },
  {
    name: "list_recommendations",
    method: "GET",
    path: "/recommendations",
    scope: "read",
    description: "Changes the enabled rules recommend (pause, negate, bid and budget moves), ranked by estimated monthly rupee impact.",
    params: { kind: "save, grow or protect (default all)", limit: "Rows to return, 1–1000 (default 100)" },
    async run(ctx, p) {
      let recs = await recommendations(ctx.db, ctx.workspaceId);
      if (p.kind === "save" || p.kind === "grow" || p.kind === "protect") recs = recs.filter((r) => r.kind === p.kind);
      return {
        recommendations: recs.slice(0, limitOf(p)).map((r) => ({ ruleId: r.rule.id, rule: r.rule.name, entityId: r.action.entityId, entityType: r.action.entityType, entityName: r.action.entityName, marketplace: r.action.marketplace, action: r.action.action, from: r.action.from ?? null, to: r.action.to ?? null, reason: r.action.reason, kind: r.kind, monthlyImpactInr: Math.round(r.impact), summary: r.summary })),
      };
    },
  },
  {
    name: "list_rules",
    method: "GET",
    path: "/rules",
    scope: "read",
    description: "Automation rules with their settings and whether they apply automatically.",
    params: {},
    async run(ctx) {
      return { rules: (await listRules(ctx.db, ctx.workspaceId)).map((r) => ({ id: r.id, name: r.name, type: r.type, enabled: r.enabled, autoApply: r.autoApply, lookbackDays: r.lookbackDays, params: r.params })) };
    },
  },
  {
    name: "apply_rule",
    method: "POST",
    path: "/rules/apply",
    scope: "write",
    description: "Applies a rule now on the marketplaces: every change it proposes, or only the listed entity ids (from list_recommendations). Needs a read & write key.",
    params: { ruleId: "Rule id (required)", entityIds: "Comma-separated entity ids to apply (default: all the rule proposes)" },
    async run(ctx, p) {
      if (!p.ruleId) throw new Error("ruleId is required");
      const only = p.entityIds ? p.entityIds.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
      const log = await applyRule(ctx.db, ctx.workspaceId, p.ruleId, { only });
      return { applied: log.filter((a) => a.status !== "failed").length, failed: log.filter((a) => a.status === "failed").length, actions: log };
    },
  },
];

export const operationByPath = (method: string, path: string) => OPERATIONS.find((o) => o.method === method && o.path === path);
export const operationByName = (name: string) => OPERATIONS.find((o) => o.name === name);

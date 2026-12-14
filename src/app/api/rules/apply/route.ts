import { NextResponse } from "next/server";
import { applyActions } from "@/lib/action-log";
import { loadDataset } from "@/lib/data";
import { parseFilters } from "@/lib/filters";
import { DEFAULT_RULES, evaluateRule } from "@/lib/rules";

/**
 * POST /api/rules/apply { ruleId, days, mp }
 * Re-evaluates the rule server-side (never trusts a client-sent action list) and applies it.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { ruleId?: string; days?: number; mp?: string };
  const rule = DEFAULT_RULES.find((r) => r.id === body.ruleId);
  if (!rule) return NextResponse.json({ error: "Unknown rule" }, { status: 404 });
  const f = parseFilters({ days: String(body.days ?? ""), mp: body.mp });
  const actions = evaluateRule(rule, await loadDataset(f.range, f.marketplaces));
  const results = await applyActions(actions);
  return NextResponse.json({ results });
}

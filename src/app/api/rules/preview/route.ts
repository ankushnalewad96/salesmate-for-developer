import { NextResponse } from "next/server";
import { apiContext } from "@/lib/auth/session";
import { previewRule } from "@/lib/services/automation";
import { listRules } from "@/lib/services/rules";

/** GET /api/rules/preview: every rule with the changes it would make now. */
export async function GET() {
  const ctx = await apiContext();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const rules = await listRules(ctx.db, ctx.workspace.id);
  const out = await Promise.all(rules.map(async (rule) => ({ rule, actions: await previewRule(ctx.db, ctx.workspace.id, rule) })));
  return NextResponse.json({ rules: out });
}

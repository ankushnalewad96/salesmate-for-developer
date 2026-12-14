import { NextResponse } from "next/server";
import { apiContext } from "@/lib/auth/session";
import { applyRule } from "@/lib/services/automation";

/** POST /api/rules/apply { ruleId } — re-evaluates server-side and applies. */
export async function POST(req: Request) {
  const ctx = await apiContext();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { ruleId?: string };
  try {
    const results = await applyRule(ctx.db, ctx.workspace.id, String(body.ruleId ?? ""));
    return NextResponse.json({ results });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 404 });
  }
}

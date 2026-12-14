import { NextResponse, type NextRequest } from "next/server";
import { apiContext } from "@/lib/auth/session";
import { recentActions } from "@/lib/services/rules";

/** GET /api/actions?limit=500 — the workspace's action log, newest first. */
export async function GET(req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const limit = Math.min(5000, Number(req.nextUrl.searchParams.get("limit")) || 500);
  return NextResponse.json({ actions: await recentActions(ctx.db, ctx.workspace.id, limit) });
}

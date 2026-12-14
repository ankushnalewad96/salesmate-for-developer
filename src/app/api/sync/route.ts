import { NextResponse } from "next/server";
import { apiContext } from "@/lib/auth/session";
import { syncWorkspace } from "@/lib/services/sync";

export const maxDuration = 300;

/** POST /api/sync — sync every store in the signed-in workspace now. */
export async function POST() {
  const ctx = await apiContext();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  return NextResponse.json({ results: await syncWorkspace(ctx.db, ctx.workspace.id) });
}

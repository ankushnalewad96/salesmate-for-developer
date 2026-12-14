import { NextResponse } from "next/server";
import { getActionLog } from "@/lib/action-log";

/** GET /api/actions — the action log, newest first. */
export async function GET() {
  return NextResponse.json({ actions: getActionLog() });
}

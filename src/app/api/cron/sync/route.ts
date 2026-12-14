import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { runScheduledTick } from "@/lib/services/scheduler";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

function authorised(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * Scheduled sync. Called by Vercel Schedules (vercel.json) or the scheduler
 * container (docker-compose.yml) with `Authorization: Bearer $CRON_SECRET`.
 */
async function handle(req: Request) {
  if (!authorised(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const result = await runScheduledTick(await getDb(), { budgetMs: 240_000 });
  console.log("[cron] scheduled sync", result);
  return NextResponse.json(result);
}

export const GET = handle;
export const POST = handle;

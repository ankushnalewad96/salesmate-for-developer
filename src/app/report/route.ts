import { NextResponse, type NextRequest } from "next/server";
import { apiContext } from "@/lib/auth/session";
import { buildReport } from "@/lib/services/email-reports";

export const dynamic = "force-dynamic";

/** GET /report?every=weekly|monthly: the emailed performance report as a page to preview or print to PDF. */
export async function GET(req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx) return NextResponse.redirect(new URL("/login?next=/report", req.url));
  const every = req.nextUrl.searchParams.get("every") === "monthly" ? "monthly" : "weekly";
  const r = await buildReport(ctx.db, ctx.workspace.id, every);
  const bar = `<div class="noprint" style="font-family:sans-serif;max-width:680px;margin:12px auto;display:flex;gap:12px;align-items:center">
<a href="/report?every=weekly">Weekly</a><a href="/report?every=monthly">Monthly</a><button onclick="window.print()" style="margin-left:auto">Print / save as PDF</button></div>
<style>@media print{.noprint{display:none}}</style>`;
  return new NextResponse(r.html.replace(/(<body[^>]*>)/, `$1${bar}`), { headers: { "content-type": "text/html; charset=utf-8" } });
}

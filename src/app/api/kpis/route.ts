import { NextResponse, type NextRequest } from "next/server";
import { apiContext } from "@/lib/auth/session";
import { previousPeriod } from "@/lib/dates";
import { parseFilters } from "@/lib/filters";
import { computeKpis, dailySeries, kpisByMarketplace } from "@/lib/kpi";
import { loadWorkspaceDataset } from "@/lib/services/dataset";

/** GET /api/kpis?mp=amazon,flipkart&days=30 for the signed-in workspace */
export async function GET(req: NextRequest) {
  const ctx = await apiContext();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const f = parseFilters(Object.fromEntries(req.nextUrl.searchParams));
  const [cur, prev] = await Promise.all([
    loadWorkspaceDataset(ctx.db, ctx.workspace.id, f.range, f.marketplaces),
    loadWorkspaceDataset(ctx.db, ctx.workspace.id, previousPeriod(f.range), f.marketplaces),
  ]);
  return NextResponse.json({
    workspace: { id: ctx.workspace.id, name: ctx.workspace.name },
    range: f.range,
    marketplaces: f.marketplaces,
    kpis: computeKpis(cur),
    previous: computeKpis(prev),
    byMarketplace: kpisByMarketplace(cur),
    daily: dailySeries(cur),
    errors: cur.errors,
  });
}

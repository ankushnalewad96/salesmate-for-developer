import { NextResponse, type NextRequest } from "next/server";
import { loadDataset } from "@/lib/data";
import { previousPeriod } from "@/lib/dates";
import { parseFilters } from "@/lib/filters";
import { computeKpis, dailySeries, kpisByMarketplace } from "@/lib/kpi";

/** GET /api/kpis?mp=amazon,flipkart&days=30 */
export async function GET(req: NextRequest) {
  const f = parseFilters(Object.fromEntries(req.nextUrl.searchParams));
  const [cur, prev] = await Promise.all([loadDataset(f.range, f.marketplaces), loadDataset(previousPeriod(f.range), f.marketplaces)]);
  return NextResponse.json({
    range: f.range,
    marketplaces: f.marketplaces,
    kpis: computeKpis(cur),
    previous: computeKpis(prev),
    byMarketplace: kpisByMarketplace(cur),
    daily: dailySeries(cur),
  });
}

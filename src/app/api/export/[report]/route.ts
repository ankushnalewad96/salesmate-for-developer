import { NextResponse } from "next/server";
import { apiContext } from "@/lib/auth/session";
import { toCsv } from "@/lib/connectors/xlsx";
import { parseFilters } from "@/lib/filters";
import type { AdMetrics } from "@/lib/kpi";
import { advertisedProductReport, campaignReport, salesDistribution, searchTermReport, targetingReport } from "@/lib/reports";
import { loadWorkspaceDataset } from "@/lib/services/dataset";
import { applyTagFilter, tagsFor } from "@/lib/services/tags";

export const dynamic = "force-dynamic";

const r2 = (n: number | null) => (n == null ? "" : String(Math.round(n * 100) / 100));
const r4 = (n: number | null) => (n == null ? "" : String(Math.round(n * 10000) / 10000));
const AD_HEAD = ["Impressions", "Clicks", "CTR", "CPC", "Spend", "Ad sales", "Ad orders", "Conversion rate", "ACoS", "ROAS", "Spend (previous)", "Ad sales (previous)", "ACoS (previous)"];
const adCols = (m: AdMetrics, p: AdMetrics | null) => [String(m.impressions), String(m.clicks), r4(m.ctr), r2(m.cpc), r2(m.spend), r2(m.adSales), String(m.adOrders), r4(m.cvr), r4(m.acos), r2(m.roas), r2(p?.spend ?? null), r2(p?.adSales ?? null), r4(p?.acos ?? null)];

/** GET /api/export/<report>?<same filters as the page> → CSV download. */
export async function GET(req: Request, { params }: { params: Promise<{ report: string }> }) {
  const ctx = await apiContext();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { report } = await params;
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const f = parseFilters(sp);
  const tags = await tagsFor(ctx.db, ctx.workspace.id);
  const [cur, prev] = await Promise.all([
    loadWorkspaceDataset(ctx.db, ctx.workspace.id, f.range, f.marketplaces).then((d) => applyTagFilter(d, tags, f.tag)),
    loadWorkspaceDataset(ctx.db, ctx.workspace.id, f.compare, f.marketplaces).then((d) => applyTagFilter(d, tags, f.tag)),
  ]);

  let rows: string[][];
  switch (report) {
    case "campaigns":
      rows = [["Campaign", "Marketplace", "Type", "State", "Daily budget", ...AD_HEAD], ...campaignReport(cur, prev, f.q).map((r) => [r.c.name, r.c.marketplace, r.c.type, r.c.state, r2(r.c.dailyBudget), ...adCols(r.m, r.prev)])];
      break;
    case "search-terms":
      rows = [["Search term", "Marketplace", "Signal", ...AD_HEAD], ...searchTermReport(cur, prev, f.q).map((r) => [r.term, r.mp, r.signal ?? "", ...adCols(r.m, r.prev)])];
      break;
    case "advertised-products":
      rows = [["Product", "SKU", "ASIN/FSN", "Marketplace", ...AD_HEAD], ...advertisedProductReport(cur, prev, f.q).map((r) => [r.title, r.sku, r.asin, r.mp, ...adCols(r.m, r.prev)])];
      break;
    case "targeting":
      rows = [["Target", "Match type", "Campaign", "Marketplace", "Bid", ...AD_HEAD], ...targetingReport(cur, prev, f.q).map((r) => [r.target, r.matchType, r.campaign, r.mp, r2(r.bid), ...adCols(r.m, r.prev)])];
      break;
    case "sales-distribution":
      rows = [["Product", "SKU", "Marketplace", "Total sales", "Ad sales", "Organic sales", "Ad share", "Ad spend", "TACoS"], ...salesDistribution(cur, f.q).map((r) => [r.title, r.sku, r.mp, r2(r.total), r2(r.adSales), r2(r.organic), r4(r.adShare), r2(r.spend), r4(r.tacos)])];
      break;
    default:
      return NextResponse.json({ error: "Unknown report" }, { status: 404 });
  }
  const name = `${report}_${f.range.from}_to_${f.range.to}.csv`;
  // BOM so Excel opens ₹ and non-English names correctly.
  return new NextResponse(`﻿${toCsv(rows)}\n`, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"` } });
}

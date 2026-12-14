import { NextResponse } from "next/server";
import { apiContext } from "@/lib/auth/session";
import { toCsv } from "@/lib/connectors/xlsx";
import { parseFilters } from "@/lib/filters";
import type { AdMetrics } from "@/lib/kpi";
import { advertisedProductReport, campaignReport, pairsReport, salesDistribution, searchTermReport, targetingReport } from "@/lib/reports";
import { loadWorkspaceDataset } from "@/lib/services/dataset";
import { applyTagFilter, tagsFor } from "@/lib/services/tags";
import { explorerRows, inventoryPlan, scpReport, sqpReport, STOCK_LABEL } from "@/lib/retail";
import { scpView, sqpView } from "@/lib/services/brand-analytics";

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
  const csv = (rows: string[][], name: string) =>
    // BOM so Excel opens ₹ and non-English names correctly.
    new NextResponse(`\uFEFF${toCsv(rows)}\n`, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}"` } });

  // Brand Analytics reports are per uploaded week/month, not per date range.
  if (report === "search-query") {
    const v = await sqpView(ctx.db, ctx.workspace.id, sp.period, sp.scope);
    const rows = sqpReport(v.rows, v.prevRows, sp.q ?? "");
    return csv(
      [
        ["Search query", "Search query score", "Search volume", "Impressions (market)", "Impressions (yours)", "Impression share", "Clicks (market)", "Clicks (yours)", "Click share", "Cart adds (market)", "Cart adds (yours)", "Cart add share", "Purchases (market)", "Purchases (yours)", "Purchase share", "Purchase share (previous)", "Signal"],
        ...rows.map((r) => [r.query, String(r.score), String(r.volume), String(r.impressions.total), String(r.impressions.brand), r4(r.share.impressions), String(r.clicks.total), String(r.clicks.brand), r4(r.share.clicks), String(r.cartAdds.total), String(r.cartAdds.brand), r4(r.share.cartAdds), String(r.purchases.total), String(r.purchases.brand), r4(r.share.purchases), r4(r.prevPurchaseShare), r.signal ?? ""]),
      ],
      `search-query-performance_${v.period?.from ?? "none"}_to_${v.period?.to ?? "none"}.csv`,
    );
  }
  if (report === "search-catalog") {
    const v = await scpView(ctx.db, ctx.workspace.id, sp.period, sp.scope);
    const products = (await loadWorkspaceDataset(ctx.db, ctx.workspace.id, f.range, ["amazon"])).products;
    const rows = scpReport(v.rows, v.prevRows, products, sp.q ?? "");
    return csv(
      [["ASIN", "SKU", "Product", "Impressions", "Clicks", "CTR", "Cart adds", "Cart add rate", "Purchases", "Conversion", "Search sales"], ...rows.map((r) => [r.asin, r.sku, r.title, String(r.impressions), String(r.clicks), r4(r.ctr), String(r.cartAdds), r4(r.cartRate), String(r.purchases), r4(r.cvr), r2(r.sales)])],
      `search-catalog-performance_${v.period?.from ?? "none"}_to_${v.period?.to ?? "none"}.csv`,
    );
  }

  const tags = await tagsFor(ctx.db, ctx.workspace.id);
  const [cur, prev] = await Promise.all([
    loadWorkspaceDataset(ctx.db, ctx.workspace.id, f.range, f.marketplaces).then((d) => applyTagFilter(d, tags, f.tag)),
    loadWorkspaceDataset(ctx.db, ctx.workspace.id, f.compare, f.marketplaces).then((d) => applyTagFilter(d, tags, f.tag)),
  ]);

  let rows: string[][];
  switch (report) {
    case "pairs": {
      const target = Math.min(1, Math.max(0.05, Number(sp.target) / 100 || 0.25));
      rows = [
        ["Product", "SKU", "ASIN/FSN", "Search term", "Marketplace", "Verdict", "Reason", "Campaigns", ...AD_HEAD],
        ...pairsReport(cur, prev, f.q, target).map((r) => [r.title, r.sku, r.asin, r.term, r.mp, r.verdict, r.reason, String(r.campaigns), ...adCols(r.m, r.prev)]),
      ];
      break;
    }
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
    case "product-explorer":
      rows = [
        ["Product", "SKU", "ASIN/FSN", "Marketplace", "Sales", "Sales (previous)", "Units", "Orders", "Sessions", "Conversion", "Buy Box", "Ad spend", "Ad sales", "TACoS", "Organic sales", "Net profit", "Days of stock"],
        ...explorerRows(cur, prev, f.q).map((r) => [r.product.title, r.product.sku, r.product.listingId, r.product.marketplace, r2(r.k.revenue), r2(r.prev?.revenue ?? null), String(r.k.units), String(r.k.orders), String(r.k.sessions), r4(r.k.sessionCvr), r4(r.product.buyBoxPct), r2(r.k.spend), r2(r.k.adSales), r4(r.k.tacos), r2(r.k.organicSales), r2(r.k.netProfit), r2(r.daysOfCover)]),
      ];
      break;
    case "inventory": {
      const n = (v: string | undefined, d: number) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : d);
      rows = [
        ["Product", "SKU", "Marketplace", "Status", "On hand", "Inbound", "Units per day", "Days of stock", "Runs out around", "Reorder qty", "Stock value at cost"],
        ...inventoryPlan(cur, { leadTimeDays: n(sp.lead, 14), targetDays: n(sp.target, 30) }, f.q).map((r) => [r.product.title, r.product.sku, r.product.marketplace, STOCK_LABEL[r.status], String(r.product.stock), String(r.product.inboundStock), r2(r.avgDailyUnits), r2(r.daysOfCover), r.stockOutDate ?? "", String(r.reorderQty), r2(r.stockValue)]),
      ];
      break;
    }
    default:
      return NextResponse.json({ error: "Unknown report" }, { status: 404 });
  }
  return csv(rows, `${report}_${f.range.from}_to_${f.range.to}.csv`);
}

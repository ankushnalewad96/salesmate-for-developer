/**
 * Builds the compact data snapshot the AI assistant answers from: period KPIs,
 * campaigns, search terms, products, stock risks and Brand Analytics signals.
 * Lists are capped so the prompt stays small whatever the account size.
 */
import type { SqpRow } from "../connectors/amazon/brand-analytics";
import { computeKpis, kpisByMarketplace, type AdMetrics, type Kpis } from "../kpi";
import { campaignReport, searchTermReport } from "../reports";
import { explorerRows, inventoryPlan, sqpReport } from "../retail";
import type { Dataset } from "../types";

const r = (n: number | null | undefined, d = 2) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10 ** d) / 10 ** d);
const pctOf = (n: number | null | undefined) => r(n == null ? null : n * 100, 1);

const kpiSummary = (k: Kpis) => ({
  sales: r(k.revenue),
  orders: k.orders,
  units: k.units,
  sessions: k.sessions,
  conversionPct: pctOf(k.sessionCvr),
  aov: r(k.aov),
  adSpend: r(k.spend),
  adSales: r(k.adSales),
  acosPct: pctOf(k.acos),
  roas: r(k.roas),
  tacosPct: pctOf(k.tacos),
  organicSales: r(k.organicSales),
  returnRatePct: pctOf(k.returnRate),
  netProfit: r(k.netProfit),
  marginPct: pctOf(k.margin),
});

const ad = (m: AdMetrics) => ({ spend: r(m.spend), adSales: r(m.adSales), acosPct: pctOf(m.acos), clicks: m.clicks, impressions: m.impressions, ctrPct: pctOf(m.ctr), cpc: r(m.cpc), orders: m.adOrders, cvrPct: pctOf(m.cvr) });

export interface AiSnapshot {
  period: { from: string; to: string; comparedWith: { from: string; to: string } };
  currency: "INR";
  totals: ReturnType<typeof kpiSummary>;
  previousTotals: ReturnType<typeof kpiSummary> | null;
  byMarketplace: Record<string, ReturnType<typeof kpiSummary>>;
  campaigns: unknown[];
  searchTerms: { topBySpend: unknown[]; wastedSpend: unknown[]; winners: unknown[] };
  products: unknown[];
  stockRisks: unknown[];
  searchQueryPerformance: { period: string; queries: unknown[] } | null;
  notes: string[];
}

export function buildSnapshot(cur: Dataset, prev: Dataset | null, sqp?: { period: string; rows: SqpRow[]; prevRows: SqpRow[] | null } | null): AiSnapshot {
  const k = computeKpis(cur);
  const terms = searchTermReport(cur, prev);
  const term = (t: (typeof terms)[number]) => ({ term: t.term, marketplace: t.mp, ...ad(t.m), previousAcosPct: pctOf(t.prev?.acos) });
  const notes: string[] = [];
  if (!cur.products.length) notes.push("No products synced yet: the seller has not connected a store or uploaded reports.");
  if (!cur.ads.length) notes.push("No advertising data in this period.");
  if (!cur.sales.some((s) => s.sessions > 0)) notes.push("No session (traffic) data in this period, so conversion is unknown.");
  if (!cur.products.some((p) => p.cogs > 0)) notes.push("Product costs (COGS) are not entered, so profit excludes cost of goods.");
  if (!sqp) notes.push("No Brand Analytics Search Query Performance report uploaded.");

  return {
    period: { from: cur.range.from, to: cur.range.to, comparedWith: prev?.range ?? cur.range },
    currency: "INR",
    totals: kpiSummary(k),
    previousTotals: prev ? kpiSummary(computeKpis(prev)) : null,
    byMarketplace: Object.fromEntries(kpisByMarketplace(cur).map((x) => [x.marketplace, kpiSummary(x.kpis)])),
    campaigns: campaignReport(cur, prev)
      .slice(0, 25)
      .map((c) => ({ name: c.c.name, marketplace: c.c.marketplace, type: c.c.type, state: c.c.state, dailyBudget: c.c.dailyBudget, targetAcosPct: pctOf(c.c.targetAcos), ...ad(c.m), previousSpend: r(c.prev?.spend), previousAcosPct: pctOf(c.prev?.acos) })),
    searchTerms: {
      topBySpend: terms.slice(0, 25).map(term),
      wastedSpend: terms.filter((t) => t.signal === "Wasted spend").slice(0, 15).map(term),
      winners: terms.filter((t) => t.signal === "Winner").slice(0, 15).map(term),
    },
    products: explorerRows(cur, prev)
      .slice(0, 30)
      .map((p) => ({
        title: p.product.title.slice(0, 80),
        sku: p.product.sku,
        id: p.product.listingId,
        marketplace: p.product.marketplace,
        price: p.product.price,
        ...kpiSummary(p.k),
        previousSales: r(p.prev?.revenue),
        buyBoxPct: pctOf(p.product.buyBoxPct),
        stock: p.product.stock,
        daysOfStock: r(p.daysOfCover, 0),
      })),
    stockRisks: inventoryPlan(cur)
      .filter((i) => ["out", "critical", "reorder", "overstock"].includes(i.status))
      .slice(0, 20)
      .map((i) => ({ sku: i.product.sku, title: i.product.title.slice(0, 60), status: i.status, stock: i.product.stock, inbound: i.product.inboundStock, unitsPerDay: r(i.avgDailyUnits), daysOfStock: r(i.daysOfCover, 0), reorderQty: i.reorderQty })),
    searchQueryPerformance: sqp
      ? {
          period: sqp.period,
          queries: sqpReport(sqp.rows, sqp.prevRows)
            .slice(0, 30)
            .map((q) => ({ query: q.query, searchVolume: q.volume, impressionSharePct: pctOf(q.share.impressions), clickSharePct: pctOf(q.share.clicks), cartAddSharePct: pctOf(q.share.cartAdds), purchaseSharePct: pctOf(q.share.purchases), previousPurchaseSharePct: pctOf(q.prevPurchaseShare), signal: q.signal })),
        }
      : null,
    notes,
  };
}

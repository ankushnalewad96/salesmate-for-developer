import { atLeast } from "@/lib/roles";
import { tagAction } from "@/app/actions/workspace";
import { MultiTrendChart, SalesSplitChart, TopBarsChart } from "@/components/Charts";
import { fmtKind } from "@/lib/format";
import { Delta, GRAN_OPTIONS, MetricTiles, ParamTabs, ReportHeader, TagBar, TagChips, TotalsRow, metricOptions, type SP } from "@/components/ReportParts";
import { adMetrics } from "@/lib/kpi";
import { MARKETPLACE_LABEL } from "@/lib/format";
import { loadPage } from "@/lib/page-data";
import { METRICS, advertisedProductReport, isGranularity, isMetric, salesTrend, topTrend, type MetricKey } from "@/lib/reports";
import { tagsOf } from "@/lib/services/tags";

const COLS: MetricKey[] = ["adSales", "spend", "acos", "adOrders", "impressions", "clicks", "ctr", "cpc", "cvr"];

export default async function AdvertisedProducts({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const page = await loadPage(Promise.resolve(sp), { previous: true });
  const { current, previous, filters, tags } = page;
  const metric = isMetric(sp.metric) ? sp.metric : "adSales";
  const g = isGranularity(sp.g) ? sp.g : filters.days === 0 || filters.days > 60 ? "W" : "D";
  const rows = advertisedProductReport(current, previous, filters.q);
  const total = adMetrics(current.ads);
  const top = rows.slice(0, 10).map((r) => ({ label: r.title, adSales: r.m.adSales, spend: r.m.spend }));
  const top5 = rows.filter((r) => r.sku !== "(unattributed)").slice(0, 5);
  const def = METRICS[metric];

  return (
    <>
      <ReportHeader page={page} sp={sp} title="Product report" exportReport="advertised-products" allowed={["amazon", "flipkart"]} searchPlaceholder="Filter by product, SKU or ASIN"
        sub="Advertising results for each advertised product." />
      <MetricTiles m={total} prev={previous ? adMetrics(previous.ads) : null} metrics={["adSales", "spend", "acos", "adOrders", "impressions", "clicks"]} />

      <div className="grid2">
        <div className="card">
          <h2>Top advertised products</h2>
          {top.length ? <TopBarsChart data={top} /> : <p className="muted">No ad data in this period.</p>}
        </div>
        <div className="card">
          <div className="card-head">
            <h2>Product sales trend</h2>
            <ParamTabs path="/advertised-products" sp={sp} param="g" options={GRAN_OPTIONS} current={g} label="Granularity" />
          </div>
          <SalesSplitChart data={salesTrend(current.sales, current.ads, filters.range, g)} granularity={g} />
        </div>
      </div>

      {top5.length > 1 && (
        <div className="card">
          <h2>{def.label}: top 5 products over time</h2>
          <ParamTabs path="/advertised-products" sp={sp} param="metric" options={metricOptions(["adSales", "spend", "acos", "roas", "adOrders", "clicks"])} current={metric} label="Metric" />
          <MultiTrendChart data={topTrend(current.ads, filters.range, g, (r) => `${r.marketplace}|${r.sku || "(unattributed)"}`, top5.map((r) => r.key), metric)} series={top5.map((r) => ({ key: r.key, label: r.title }))} kind={def.kind} granularity={g} />
        </div>
      )}

      <form action={tagAction} className="card">
        <TagBar entityType="product" tags={tags.all} noun="products" readOnly={!atLeast(page.workspace.role, "member")} />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th aria-label="Select" /><th className="left">Ad product</th><th className="left">ASIN / FSN</th><th className="left">Marketplace</th>
                {COLS.map((c) => <th key={c}>{METRICS[c].label}</th>)}
                <th>Ad sales change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>{r.sku !== "(unattributed)" && <input type="checkbox" name="key" value={r.sku} aria-label={`Select ${r.title}`} />}</td>
                  <td className="left">
                    {r.title}
                    <div className="muted">{r.sku}<TagChips tags={tagsOf(tags, "product", r.sku)} /></div>
                  </td>
                  <td className="left">{r.asin}</td>
                  <td className="left">{MARKETPLACE_LABEL[r.mp]}</td>
                  {COLS.map((c) => <td key={c}>{fmtKind(r.m[c], METRICS[c].kind)}</td>)}
                  <td><Delta cur={r.m.adSales} prev={r.prev?.adSales ?? null} /></td>
                </tr>
              ))}
              {rows.length > 0 && <TotalsRow m={total} cols={COLS} leading={4} />}
            </tbody>
          </table>
          {!rows.length && <p className="muted">No advertised products in this period.</p>}
        </div>
      </form>
    </>
  );
}

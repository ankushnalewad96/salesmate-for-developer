import { MultiTrendChart, TopBarsChart, TrendChart } from "@/components/Charts";
import { fmtKind } from "@/lib/format";
import { Delta, GRAN_OPTIONS, MetricTiles, ParamTabs, ReportHeader, TotalsRow, metricOptions, type SP } from "@/components/ReportParts";
import { adMetrics } from "@/lib/kpi";
import { MARKETPLACE_LABEL } from "@/lib/format";
import { loadPage } from "@/lib/page-data";
import { METRICS, adTrend, isGranularity, isMetric, searchTermReport, topTrend, type MetricKey } from "@/lib/reports";

const TILE_METRICS: MetricKey[] = ["acos", "adSales", "spend", "impressions", "cpc", "adOrders"];
const TREND_METRICS: MetricKey[] = ["adSales", "spend", "acos", "roas", "clicks", "impressions", "cpc", "adOrders", "cvr"];
const COLS: MetricKey[] = ["impressions", "clicks", "ctr", "cpc", "spend", "adOrders", "adSales", "cvr", "acos"];

export default async function SearchTerms({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const page = await loadPage(Promise.resolve(sp), { previous: true });
  const { current, previous, filters } = page;
  const metric = isMetric(sp.metric) ? sp.metric : "adSales";
  const g = isGranularity(sp.g) ? sp.g : filters.days === 0 || filters.days > 60 ? "W" : "D";

  const rows = searchTermReport(current, previous, filters.q);
  const termAds = current.ads.filter((r) => r.searchTerm && (!filters.q || r.searchTerm.toLowerCase().includes(filters.q.toLowerCase())));
  const prevAds = previous?.ads.filter((r) => r.searchTerm && (!filters.q || r.searchTerm.toLowerCase().includes(filters.q.toLowerCase()))) ?? [];
  const total = adMetrics(termAds);
  const wasted = rows.filter((r) => r.signal === "Wasted spend").reduce((s, r) => s + r.m.spend, 0);
  const top = rows.slice(0, 10).map((r) => ({ label: r.term, adSales: r.m.adSales, spend: r.m.spend }));
  const top5 = rows.slice(0, 5);
  const def = METRICS[metric];

  return (
    <>
      <ReportHeader page={page} sp={sp} title="Search term report" exportReport="search-terms" allowed={["amazon", "flipkart"]} searchPlaceholder="Filter search terms"
        sub={<>What shoppers typed before clicking your ads. {fmtKind(wasted, "money")} went to terms with 20+ clicks and no orders.</>} />
      <MetricTiles m={total} prev={previous ? adMetrics(prevAds) : null} metrics={TILE_METRICS} />

      <div className="grid2">
        <div className="card">
          <h2>Top search terms</h2>
          <p className="muted">By ad spend in this period</p>
          {top.length ? <TopBarsChart data={top} /> : <p className="muted">No search-term data in this period.</p>}
        </div>
        <div className="card">
          <div className="card-head">
            <h2>Search term trend</h2>
            <ParamTabs path="/search-terms" sp={sp} param="g" options={GRAN_OPTIONS} current={g} label="Granularity" />
          </div>
          <ParamTabs path="/search-terms" sp={sp} param="metric" options={metricOptions(TREND_METRICS)} current={metric} label="Metric" />
          <TrendChart data={adTrend(termAds, filters.range, g) as unknown as Record<string, unknown>[]} metric={metric} label={def.label} kind={def.kind} granularity={g} />
        </div>
      </div>

      {top5.length > 1 && (
        <div className="card">
          <h2>{def.label}: top 5 search terms over time</h2>
          <MultiTrendChart
            data={topTrend(termAds, filters.range, g, (r) => `${r.marketplace}|${r.searchTerm}`, top5.map((r) => r.key), metric)}
            series={top5.map((r) => ({ key: r.key, label: r.term }))}
            kind={def.kind}
            granularity={g}
          />
        </div>
      )}

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th className="left">Search term</th><th className="left">Marketplace</th><th className="left">Signal</th>
                {COLS.map((c) => <th key={c}>{METRICS[c].label}</th>)}
                <th>ACoS change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="left">{r.term}</td>
                  <td className="left">{MARKETPLACE_LABEL[r.mp]}</td>
                  <td className="left">{r.signal === "Wasted spend" ? <span className="status critical">Wasted spend</span> : r.signal === "Winner" ? <span className="status good">Winner</span> : ""}</td>
                  {COLS.map((c) => <td key={c}>{fmtKind(r.m[c], METRICS[c].kind)}</td>)}
                  <td><Delta cur={r.m.acos} prev={r.prev?.acos ?? null} goodWhen="down" /></td>
                </tr>
              ))}
              {rows.length > 0 && <TotalsRow m={total} cols={COLS} leading={3} />}
            </tbody>
          </table>
          {!rows.length && <p className="muted">No search terms in this period. Upload a search term report or connect the Ads API under Stores &amp; sync.</p>}
        </div>
      </div>
    </>
  );
}

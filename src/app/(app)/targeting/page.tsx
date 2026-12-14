import { MultiTrendChart } from "@/components/Charts";
import { fmtKind } from "@/lib/format";
import { Delta, GRAN_OPTIONS, MetricTiles, ParamTabs, ReportHeader, TotalsRow, metricOptions, type SP } from "@/components/ReportParts";
import { adMetrics } from "@/lib/kpi";
import { MARKETPLACE_LABEL } from "@/lib/format";
import { loadPage } from "@/lib/page-data";
import { METRICS, isGranularity, isMetric, targetingReport, topTrend, type MetricKey } from "@/lib/reports";

const COLS: MetricKey[] = ["impressions", "clicks", "ctr", "cpc", "spend", "adOrders", "adSales", "cvr", "acos", "roas"];

export default async function Targeting({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const page = await loadPage(Promise.resolve(sp), { previous: true });
  const { current, previous, filters } = page;
  const metric = isMetric(sp.metric) ? sp.metric : "spend";
  const g = isGranularity(sp.g) ? sp.g : filters.days === 0 || filters.days > 60 ? "W" : "D";
  const rows = targetingReport(current, previous, filters.q);
  const total = adMetrics(current.ads);
  const top5 = rows.slice(0, 5);
  const def = METRICS[metric];

  return (
    <>
      <ReportHeader page={page} sp={sp} title="Targeting report" exportReport="targeting" allowed={["amazon", "flipkart"]} searchPlaceholder="Filter keywords or campaigns"
        sub="Keywords, product targets and auto-targeting groups, with bids and results." />
      <MetricTiles m={total} prev={previous ? adMetrics(previous.ads) : null} metrics={["spend", "adSales", "acos", "clicks", "cpc", "cvr"]} />

      {top5.length > 1 && (
        <div className="card">
          <div className="card-head">
            <h2>Targetings trend</h2>
            <ParamTabs path="/targeting" sp={sp} param="g" options={GRAN_OPTIONS} current={g} label="Granularity" />
          </div>
          <ParamTabs path="/targeting" sp={sp} param="metric" options={metricOptions(["spend", "adSales", "acos", "roas", "clicks", "cpc", "adOrders"])} current={metric} label="Metric" />
          <MultiTrendChart data={topTrend(current.ads, filters.range, g, (r) => r.keywordId || `campaign:${r.campaignId}`, top5.map((r) => r.key), metric)} series={top5.map((r) => ({ key: r.key, label: r.target }))} kind={def.kind} granularity={g} />
        </div>
      )}

      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th className="left">Target</th><th className="left">Match</th><th className="left">Campaign</th><th className="left">Marketplace</th><th>Bid</th>
                {COLS.map((c) => <th key={c}>{METRICS[c].label}</th>)}
                <th>ACoS change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="left">
                    {r.target}
                    {r.duplicates > 1 && <div><span className="status warning" title="The same keyword and match type is in more than one enabled campaign, so they bid against each other">Duplicate in {r.duplicates} campaigns</span></div>}
                  </td>
                  <td className="left">{r.matchType}</td>
                  <td className="left muted">{r.campaign}</td>
                  <td className="left">{MARKETPLACE_LABEL[r.mp]}</td>
                  <td>{r.bid ? fmtKind(r.bid, "money2") : "n/a"}</td>
                  {COLS.map((c) => <td key={c}>{fmtKind(r.m[c], METRICS[c].kind)}</td>)}
                  <td><Delta cur={r.m.acos} prev={r.prev?.acos ?? null} goodWhen="down" /></td>
                </tr>
              ))}
              {rows.length > 0 && <TotalsRow m={total} cols={COLS} leading={5} />}
            </tbody>
          </table>
          {!rows.length && <p className="muted">No targeting data in this period.</p>}
        </div>
      </div>
    </>
  );
}

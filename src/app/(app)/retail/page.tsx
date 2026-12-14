import Link from "next/link";
import { TrendChart } from "@/components/Charts";
import { GRAN_OPTIONS, KpiTiles, ParamTabs, ReportHeader, type SP } from "@/components/ReportParts";
import { fmtKind, MARKETPLACE_LABEL } from "@/lib/format";
import { computeKpis, kpisByMarketplace } from "@/lib/kpi";
import { loadPage } from "@/lib/page-data";
import { isGranularity } from "@/lib/reports";
import { explorerRows, isRetailMetric, movers, RETAIL_METRICS, retailTrend } from "@/lib/retail";

const TILE_METRICS = ["revenue", "units", "orders", "sessions", "sessionCvr", "aov", "organicSales", "tacos", "returnRate", "netProfit"] as const;

export default async function RetailOverview({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const page = await loadPage(Promise.resolve(sp), { previous: true });
  const { current, previous, filters } = page;
  const g = isGranularity(sp.g) ? sp.g : filters.days === 0 || filters.days > 60 ? "W" : "D";
  const metric = isRetailMetric(sp.metric) ? sp.metric : "revenue";
  const k = computeKpis(current);
  const p = previous ? computeKpis(previous) : null;
  const rows = explorerRows(current, previous);
  const { up, down } = movers(rows);
  const byMp = kpisByMarketplace(current);
  const prevByMp = new Map(previous ? kpisByMarketplace(previous).map((x) => [x.marketplace, x.kpis]) : []);

  return (
    <>
      <ReportHeader page={page} sp={sp} title="Retail overview" sub="Total store performance: all sales (ads and organic), traffic, conversion and profit, compared with the previous period." />
      <KpiTiles tiles={TILE_METRICS.map((m) => ({ label: RETAIL_METRICS[m].label, cur: k[m], prev: p?.[m] ?? null, kind: RETAIL_METRICS[m].kind, goodWhen: RETAIL_METRICS[m].goodWhen }))} />

      <div className="card">
        <div className="card-head">
          <h2>{RETAIL_METRICS[metric].label} over time</h2>
          <ParamTabs path="/retail" sp={sp} param="g" options={GRAN_OPTIONS} current={g} label="Granularity" />
        </div>
        <ParamTabs path="/retail" sp={sp} param="metric" options={TILE_METRICS.map((m) => [m, RETAIL_METRICS[m].label])} current={metric} label="Metric" />
        <TrendChart data={retailTrend(current, g)} metric={metric} label={RETAIL_METRICS[metric].label} kind={RETAIL_METRICS[metric].kind} granularity={g} />
      </div>

      <div className="card">
        <h2>By marketplace</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th className="left">Marketplace</th><th>Sales</th><th>Change</th><th>Units</th><th>Orders</th><th>Sessions</th><th>Conversion</th><th>TACoS</th><th>Net profit</th></tr>
            </thead>
            <tbody>
              {byMp.map(({ marketplace, kpis }) => {
                const prev = prevByMp.get(marketplace);
                return (
                  <tr key={marketplace}>
                    <td className="left">{MARKETPLACE_LABEL[marketplace]}</td>
                    <td>{fmtKind(kpis.revenue, "money")}</td>
                    <td className="muted">{prev ? fmtKind(prev.revenue ? (kpis.revenue - prev.revenue) / prev.revenue : null, "pct") : "n/a"}</td>
                    <td>{fmtKind(kpis.units, "count")}</td>
                    <td>{fmtKind(kpis.orders, "count")}</td>
                    <td>{kpis.sessions ? fmtKind(kpis.sessions, "count") : <span className="muted">n/a</span>}</td>
                    <td>{fmtKind(kpis.sessionCvr, "pct")}</td>
                    <td>{fmtKind(kpis.tacos, "pct")}</td>
                    <td>{fmtKind(kpis.netProfit, "money")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!byMp.length && <p className="muted">Connect a store or upload reports to see sales here.</p>}
        </div>
      </div>

      <div className="split">
        {[
          ["Biggest gains", up],
          ["Biggest drops", down],
        ].map(([title, list]) => (
          <div className="card" key={title as string}>
            <h2>{title as string}</h2>
            <div className="table-wrap">
              <table>
                <thead><tr><th className="left">Product</th><th>Sales</th><th>Change</th></tr></thead>
                <tbody>
                  {(list as typeof up).map((r) => (
                    <tr key={r.key}>
                      <td className="left"><Link href={`/product-explorer/${encodeURIComponent(r.key)}`}>{r.product.title}</Link><div className="muted">{r.product.sku}</div></td>
                      <td>{fmtKind(r.k.revenue, "money")}</td>
                      <td>{r.change > 0 ? "+" : "−"}{fmtKind(Math.abs(r.change), "money")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!(list as typeof up).length && <p className="muted">No change against the previous period.</p>}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

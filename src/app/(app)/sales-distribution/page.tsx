import { SalesSplitChart } from "@/components/Charts";
import { fmtKind } from "@/lib/format";
import { GRAN_OPTIONS, ParamTabs, ReportHeader, type SP } from "@/components/ReportParts";
import { computeKpis } from "@/lib/kpi";
import { MARKETPLACE_LABEL } from "@/lib/format";
import { loadPage } from "@/lib/page-data";
import { isGranularity, salesDistribution, salesTrend } from "@/lib/reports";

export default async function SalesDistribution({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const page = await loadPage(Promise.resolve(sp), { previous: true });
  const { current, filters } = page;
  const g = isGranularity(sp.g) ? sp.g : filters.days === 0 || filters.days > 60 ? "W" : "D";
  const rows = salesDistribution(current, filters.q);
  const k = computeKpis(current);

  return (
    <>
      <ReportHeader page={page} sp={sp} title="Sales distribution" exportReport="sales-distribution" searchPlaceholder="Filter products"
        sub={<>How much of each product&apos;s sales comes from ads. Overall: {fmtKind(k.adSalesShare, "pct")} from ads, {fmtKind(k.organicSales, "money")} organic, TACoS {fmtKind(k.tacos, "pct")}.</>} />
      <div className="card">
        <div className="card-head">
          <h2>Organic vs ad sales</h2>
          <ParamTabs path="/sales-distribution" sp={sp} param="g" options={GRAN_OPTIONS} current={g} label="Granularity" />
        </div>
        <SalesSplitChart data={salesTrend(current.sales, current.ads, filters.range, g)} granularity={g} />
      </div>
      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th className="left">Product</th><th className="left">Marketplace</th><th>Total sales</th><th>Ad sales</th><th>Organic sales</th><th>Ad share</th><th>Ad spend</th><th>TACoS</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="left">{r.title}<div className="muted">{r.sku}</div></td>
                  <td className="left">{MARKETPLACE_LABEL[r.mp]}</td>
                  <td>{fmtKind(r.total, "money")}</td>
                  <td>{fmtKind(r.adSales, "money")}</td>
                  <td>{fmtKind(r.organic, "money")}</td>
                  <td>
                    <div className="bar-cell">
                      <span className="bar" style={{ width: `${Math.round((r.adShare ?? 0) * 60)}px` }} />
                      {fmtKind(r.adShare, "pct")}
                    </div>
                  </td>
                  <td>{fmtKind(r.spend, "money")}</td>
                  <td>{fmtKind(r.tacos, "pct")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="muted">No sales in this period.</p>}
        </div>
      </div>
    </>
  );
}

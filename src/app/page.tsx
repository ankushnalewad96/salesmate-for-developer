import { Suspense } from "react";
import { SalesCompositionChart, SpendChart } from "@/components/Charts";
import { FilterBar } from "@/components/FilterBar";
import { KpiTile } from "@/components/KpiTile";
import { computeKpis, dailySeries, kpisByMarketplace } from "@/lib/kpi";
import { inr, MARKETPLACE_LABEL, num, pct, x2 } from "@/lib/format";
import { loadPage, type SearchParams } from "@/lib/page-data";

export default async function Dashboard({ searchParams }: { searchParams: SearchParams }) {
  const { filters, current, previous, rangeLabel } = await loadPage(searchParams, { previous: true });
  const k = computeKpis(current);
  const p = computeKpis(previous!);
  const series = dailySeries(current);
  const byMp = kpisByMarketplace(current);
  const maxRev = Math.max(...byMp.map((m) => m.kpis.revenue), 1);

  return (
    <>
      <h1>Dashboard</h1>
      <Suspense>
        <FilterBar marketplaces={filters.marketplaces} days={filters.days} rangeLabel={rangeLabel} errors={current.errors} />
      </Suspense>

      <div className="tiles">
        <KpiTile label="Total sales" value={inr(k.revenue, true)} current={k.revenue} previous={p.revenue} />
        <KpiTile label="Orders" value={num(k.orders)} current={k.orders} previous={p.orders} />
        <KpiTile label="Net profit" value={inr(k.netProfit, true)} current={k.netProfit} previous={p.netProfit} hint="Sales − COGS − marketplace fees − refunds − ad spend" />
        <KpiTile label="Net margin" value={pct(k.margin)} current={k.margin} previous={p.margin} />
        <KpiTile label="Ad spend" value={inr(k.spend, true)} current={k.spend} previous={p.spend} goodWhen="down" />
        <KpiTile label="Ad sales" value={inr(k.adSales, true)} current={k.adSales} previous={p.adSales} />
        <KpiTile label="ACoS" value={pct(k.acos)} current={k.acos} previous={p.acos} goodWhen="down" hint="Ad spend ÷ ad sales" />
        <KpiTile label="TACoS" value={pct(k.tacos)} current={k.tacos} previous={p.tacos} goodWhen="down" hint="Ad spend ÷ total sales" />
        <KpiTile label="ROAS" value={x2(k.roas)} current={k.roas} previous={p.roas} hint="Ad sales ÷ ad spend" />
        <KpiTile label="Ad conversion rate" value={pct(k.cvr)} current={k.cvr} previous={p.cvr} hint="Ad orders ÷ clicks" />
        <KpiTile label="CPC" value={k.cpc == null ? "n/a" : `₹${k.cpc.toFixed(2)}`} current={k.cpc} previous={p.cpc} goodWhen="down" />
        <KpiTile label="Avg order value" value={inr(k.aov)} current={k.aov} previous={p.aov} />
      </div>

      <div className="grid2">
        <div className="card">
          <h2>Total sales: organic vs ads</h2>
          <SalesCompositionChart data={series} />
        </div>
        <div className="card">
          <h2>Daily ad spend</h2>
          <SpendChart data={series} />
        </div>
      </div>

      <div className="card">
        <h2>By marketplace</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Marketplace</th><th>Sales</th><th>Orders</th><th>Ad spend</th><th>Ad sales</th><th>ACoS</th><th>TACoS</th><th>ROAS</th><th>Net profit</th><th>Margin</th>
              </tr>
            </thead>
            <tbody>
              {byMp.map(({ marketplace, kpis: m }) => (
                <tr key={marketplace}>
                  <td>{MARKETPLACE_LABEL[marketplace]}</td>
                  <td>
                    <div className="bar-cell">
                      <span className="bar" style={{ width: `${(m.revenue / maxRev) * 80}px` }} />
                      {inr(m.revenue)}
                    </div>
                  </td>
                  <td>{num(m.orders)}</td>
                  {m.impressions > 0 ? (
                    <>
                      <td>{inr(m.spend)}</td>
                      <td>{inr(m.adSales)}</td>
                      <td>{pct(m.acos)}</td>
                      <td>{pct(m.tacos)}</td>
                      <td>{x2(m.roas)}</td>
                    </>
                  ) : (
                    <td colSpan={5} className="muted" style={{ textAlign: "center" }}>No ads data from this marketplace</td>
                  )}
                  <td>{inr(m.netProfit)}</td>
                  <td>{pct(m.margin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

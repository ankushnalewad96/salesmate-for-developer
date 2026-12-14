import { saveCostsAction } from "@/app/actions/workspace";
import { ActionForm } from "@/components/ActionForm";
import { ReportHeader } from "@/components/ReportParts";
import { productRows, unitCosts } from "@/lib/kpi";
import { inr, MARKETPLACE_LABEL, num, pct } from "@/lib/format";
import { loadPage, type SearchParams } from "@/lib/page-data";

export default async function Products({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const page = await loadPage(Promise.resolve(sp));
  const { filters, current } = page;
  const q = filters.q.toLowerCase();
  const rows = productRows(current)
    .filter(({ product: p }) => !q || [p.title, p.sku, p.listingId].some((f) => f.toLowerCase().includes(q)))
    .sort((a, b) => b.kpis.revenue - a.kpis.revenue);

  return (
    <>
      <ReportHeader page={page} sp={sp} title="Products & profit" searchPlaceholder="Filter by product, SKU or ASIN"
        sub="Per-SKU profit after cost of goods, marketplace fees, refunds and ad spend, plus stock cover at the current sales rate." />

      <div className="card">
        <h2>Profitability</h2>
        <p className="sub">Enter each product&apos;s landed cost (COGS) so profit is accurate. Marketplaces don&apos;t report it.</p>
        <ActionForm action={saveCostsAction} submit="Save costs">
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Product</th><th className="left">Marketplace</th><th>Price</th><th>Cost (COGS) ₹</th><th>Unit margin before ads</th><th>Units</th><th>Sales</th><th>Ad spend</th><th>TACoS</th><th>Fees</th><th>Net profit</th><th>Margin</th><th>Return rate</th></tr>
            </thead>
            <tbody>
              {rows.map(({ product: p, kpis: k }) => (
                <tr key={`${p.marketplace}:${p.sku}`}>
                  <td className="wrap">{p.title}<div className="muted">{p.sku} · {p.listingId}</div></td>
                  <td className="left">{MARKETPLACE_LABEL[p.marketplace]}</td>
                  <td>{inr(p.price)}</td>
                  <td><input className="cost-input" name={`cogs|${p.marketplace}|${p.sku}`} type="number" min={0} step="any" defaultValue={p.cogs || ""} placeholder="0" aria-label={`Cost of ${p.sku}`} /></td>
                  <td>{inr(unitCosts(p).contribution)}</td>
                  <td>{num(k.units)}</td>
                  <td>{inr(k.revenue)}</td>
                  <td>{inr(k.spend)}</td>
                  <td>{pct(k.tacos)}</td>
                  <td>{inr(k.marketplaceFees)}</td>
                  <td>{inr(k.netProfit)}</td>
                  <td>{pct(k.margin)}</td>
                  <td>{pct(k.returnRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </ActionForm>
      </div>

      <div className="card">
        <h2>Inventory</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Product</th><th className="left">Marketplace</th><th>On hand</th><th>Inbound</th><th>Units/day</th><th>Days of cover</th><th className="left">Status</th><th>Buy Box</th><th>Best seller rank</th></tr>
            </thead>
            <tbody>
              {rows
                .slice()
                .sort((a, b) => (a.daysOfCover ?? Infinity) - (b.daysOfCover ?? Infinity))
                .map(({ product: p, avgDailyUnits, daysOfCover }) => {
                  const status = daysOfCover == null ? null : daysOfCover < 7 ? "critical" : daysOfCover < 14 ? "serious" : daysOfCover < 30 ? "warning" : "good";
                  const label = { critical: "Stock-out risk", serious: "Reorder now", warning: "Reorder soon", good: "Healthy" } as const;
                  return (
                    <tr key={`${p.marketplace}:${p.sku}`}>
                      <td className="wrap">{p.title}<div className="muted">{p.sku}</div></td>
                      <td className="left">{MARKETPLACE_LABEL[p.marketplace]}</td>
                      <td>{num(p.stock)}</td>
                      <td>{num(p.inboundStock)}</td>
                      <td>{avgDailyUnits.toFixed(1)}</td>
                      <td>{daysOfCover == null ? "n/a" : daysOfCover.toFixed(0)}</td>
                      <td className="left">{status && <span className={`status ${status}`}>{label[status]}</span>}</td>
                      <td>{p.buyBoxPct == null ? <span className="muted">n/a</span> : pct(p.buyBoxPct, 0)}</td>
                      <td>{p.rank == null ? "n/a" : `#${num(p.rank)}`}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

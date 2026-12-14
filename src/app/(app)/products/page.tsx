import Link from "next/link";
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
        sub="Per-SKU profit after cost of goods, marketplace fees, refunds and ad spend." />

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

      <p className="muted">
        Stock levels, days of cover and reorder quantities are on the <Link href="/inventory">Inventory planner</Link>. Sales, traffic and conversion per product are in the <Link href="/product-explorer">Product explorer</Link>.
      </p>
    </>
  );
}

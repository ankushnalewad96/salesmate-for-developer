import Link from "next/link";
import { hrefWith, KpiTiles, ReportHeader, type SP } from "@/components/ReportParts";
import { fmtKind, MARKETPLACE_LABEL } from "@/lib/format";
import { loadPage } from "@/lib/page-data";
import { inventoryPlan, STOCK_LABEL, STOCK_TONE, type StockStatus } from "@/lib/retail";

const int = (v: unknown, def: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n <= max ? n : def;
};
const STATUSES: StockStatus[] = ["out", "critical", "reorder", "healthy", "overstock", "no-sales"];

export default async function Inventory({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const page = await loadPage(Promise.resolve(sp));
  const { current, filters } = page;
  const lead = int(sp.lead, 14, 180);
  const target = int(sp.target, 30, 365);
  const all = inventoryPlan(current, { leadTimeDays: lead, targetDays: target }, filters.q);
  const status = STATUSES.find((s) => s === sp.status) ?? null;
  const rows = status ? all.filter((r) => r.status === status) : all;
  const count = (s: StockStatus) => all.filter((r) => r.status === s).length;
  const atRisk = all.reduce((t, r) => t + r.revenueAtRisk, 0);
  const value = all.reduce((t, r) => t + r.stockValue, 0);
  const overstockValue = all.filter((r) => r.status === "overstock").reduce((t, r) => t + r.stockValue, 0);

  return (
    <>
      <ReportHeader page={page} sp={sp} title="Inventory planner" exportReport="inventory" searchPlaceholder="Filter by product or SKU"
        sub={<>Days of stock at the sales rate of the selected period, counting inbound units. Reorder suggestions cover a {lead}-day lead time plus {target} days of sales.</>} />
      <KpiTiles tiles={[
        { label: "Out of stock or out within a week", cur: count("out") + count("critical"), kind: "count" },
        { label: "Need reordering", cur: count("reorder"), kind: "count" },
        { label: "Sales at risk per day", cur: atRisk, kind: "money", hint: "Daily sales of products that are out or run out within a week" },
        { label: "Stock value at cost", cur: value, kind: "money", hint: "On hand + inbound × COGS (enter COGS on Products & profit)" },
        { label: "Tied up in overstock", cur: overstockValue, kind: "money" },
      ]} />

      <div className="card">
        <form className="period-select" method="get">
          {Object.entries(sp).filter(([k, v]) => typeof v === "string" && !["lead", "target"].includes(k)).map(([k, v]) => <input key={k} type="hidden" name={k} value={v as string} />)}
          <label>Supplier lead time (days) <input name="lead" type="number" min={1} max={180} defaultValue={lead} style={{ width: 70 }} /></label>
          <label>Keep stock for (days) <input name="target" type="number" min={1} max={365} defaultValue={target} style={{ width: 70 }} /></label>
          <button className="btn secondary">Recalculate</button>
        </form>
        <div className="seg seg-sm" role="group" aria-label="Status">
          <Link aria-current={status == null ? "true" : undefined} href={hrefWith("/inventory", sp, { status: null })}>All ({all.length})</Link>
          {STATUSES.map((s) => (
            <Link key={s} aria-current={status === s ? "true" : undefined} href={hrefWith("/inventory", sp, { status: s })}>{STOCK_LABEL[s]} ({count(s)})</Link>
          ))}
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th className="left">Product</th><th className="left">Marketplace</th><th className="left">Status</th><th>On hand</th><th>Inbound</th><th>Units/day</th><th>Days of stock</th><th>Runs out around</th><th>Reorder qty</th><th>Stock value</th><th>Buy Box</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="left wrap"><Link href={hrefWith(`/product-explorer/${encodeURIComponent(r.key)}`, sp, { status: null, lead: null, target: null, q: null })}>{r.product.title}</Link><div className="muted">{r.product.sku}</div></td>
                  <td className="left">{MARKETPLACE_LABEL[r.product.marketplace]}</td>
                  <td className="left"><span className={`status ${STOCK_TONE[r.status]}`}>{STOCK_LABEL[r.status]}</span></td>
                  <td>{fmtKind(r.product.stock, "count")}</td>
                  <td>{fmtKind(r.product.inboundStock, "count")}</td>
                  <td>{r.avgDailyUnits.toFixed(1)}</td>
                  <td>{r.daysOfCover == null ? <span className="muted">n/a</span> : Math.round(r.daysOfCover)}</td>
                  <td>{r.stockOutDate ?? <span className="muted">n/a</span>}</td>
                  <td>{r.reorderQty ? fmtKind(r.reorderQty, "count") : <span className="muted">0</span>}</td>
                  <td>{r.product.cogs ? fmtKind(r.stockValue, "money") : <span className="muted">add COGS</span>}</td>
                  <td>{r.product.buyBoxPct == null ? <span className="muted">n/a</span> : fmtKind(r.product.buyBoxPct, "pct")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="muted">No products match.</p>}
        </div>
      </div>
    </>
  );
}

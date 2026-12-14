import Link from "next/link";
import { PeriodPicker, UploadGuide } from "@/components/BrandAnalyticsParts";
import { hrefWith, KpiTiles, type SP } from "@/components/ReportParts";
import { requireContext } from "@/lib/auth/session";
import { fmtKind, signedPct } from "@/lib/format";
import { delta, ratio } from "@/lib/kpi";
import { scpReport } from "@/lib/retail";
import { scpView } from "@/lib/services/brand-analytics";
import { loadWorkspaceDataset } from "@/lib/services/dataset";
import { lastNDays } from "@/lib/dates";

const str = (v: SP[string]) => (typeof v === "string" ? v : "");

export default async function SearchCatalogPerformance({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { db, workspace } = await requireContext();
  const v = await scpView(db, workspace.id, str(sp.period), str(sp.scope));
  const q = str(sp.q);
  const products = v.period ? (await loadWorkspaceDataset(db, workspace.id, lastNDays(1), ["amazon"])).products : [];
  const rows = scpReport(v.rows, v.prevRows, products, q);
  const sum = (rs: { impressions: number; clicks: number; cartAdds?: number; purchases: number; sales: number }[]) =>
    rs.reduce((t, r) => ({ impressions: t.impressions + r.impressions, clicks: t.clicks + r.clicks, purchases: t.purchases + r.purchases, sales: t.sales + r.sales }), { impressions: 0, clicks: 0, purchases: 0, sales: 0 });
  const t = sum(rows);
  const pt = v.prevRows ? sum(v.prevRows) : null;
  const change = (c: number | null, p: number | null | undefined) => {
    const d = delta(c, p ?? null);
    return d == null ? null : <div className="delta"><span className={d > 0 ? "up-good" : "down-bad"}>{signedPct(d)}</span></div>;
  };

  return (
    <>
      <div className="report-head">
        <div>
          <h1>Search catalog performance</h1>
          <p className="sub">How each of your products performs in Amazon search: impressions, clicks, cart adds and purchases from search, and the sales they bring.</p>
        </div>
        {v.period && <div className="report-actions"><a className="btn secondary" href={hrefWith("/api/export/search-catalog", sp, {})} download>Export CSV</a></div>}
      </div>
      {!v.period ? (
        <UploadGuide report="Search Catalog Performance" steps={[
          "Seller Central → Brands → Brand Analytics → Search Catalog Performance.",
          "Choose Reporting range: Weekly and the week.",
          "Click Generate Download → Download Center → download the .csv.",
        ]} />
      ) : (
        <>
          <PeriodPicker {...v} q={q} placeholder="Filter by ASIN or product" />
          <KpiTiles tiles={[
            { label: "Search impressions", cur: t.impressions, prev: pt ? pt.impressions : undefined, kind: "count" },
            { label: "Search clicks", cur: t.clicks, prev: pt ? pt.clicks : undefined, kind: "count" },
            { label: "Click-through rate", cur: ratio(t.clicks, t.impressions), prev: pt ? ratio(pt.clicks, pt.impressions) : undefined, kind: "pct" },
            { label: "Purchases from search", cur: t.purchases, prev: pt ? pt.purchases : undefined, kind: "count" },
            { label: "Conversion", cur: ratio(t.purchases, t.clicks), prev: pt ? ratio(pt.purchases, pt.clicks) : undefined, kind: "pct" },
            { label: "Search sales", cur: t.sales, prev: pt ? pt.sales : undefined, kind: "money" },
          ]} />
          <div className="card">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th className="left">Product</th><th>Impressions</th><th>Clicks</th><th>CTR</th><th>Cart adds</th><th>Cart add rate</th><th>Purchases</th><th>Conversion</th><th>Search sales</th></tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.asin}>
                      <td className="left wrap">{r.sku ? <Link href={`/product-explorer/${encodeURIComponent(`amazon|${r.sku}`)}`}>{r.title}</Link> : r.title}<div className="muted">{r.asin}{r.sku && ` · ${r.sku}`}</div></td>
                      <td>{fmtKind(r.impressions, "count")}{change(r.impressions, r.prev?.impressions)}</td>
                      <td>{fmtKind(r.clicks, "count")}{change(r.clicks, r.prev?.clicks)}</td>
                      <td>{fmtKind(r.ctr, "pct")}</td>
                      <td>{fmtKind(r.cartAdds, "count")}</td>
                      <td>{fmtKind(r.cartRate, "pct")}</td>
                      <td>{fmtKind(r.purchases, "count")}{change(r.purchases, r.prev?.purchases)}</td>
                      <td>{fmtKind(r.cvr, "pct")}</td>
                      <td>{fmtKind(r.sales, "money")}{change(r.sales, r.prev?.sales)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && <p className="muted">No products match.</p>}
            </div>
          </div>
        </>
      )}
    </>
  );
}

import Link from "next/link";
import { ReportHeader, TagChips, type SP } from "@/components/ReportParts";
import { fmtKind, MARKETPLACE_LABEL, signedPct } from "@/lib/format";
import { delta } from "@/lib/kpi";
import { loadPage } from "@/lib/page-data";
import { explorerRows } from "@/lib/retail";
import { tagsOf } from "@/lib/services/tags";

export default async function ProductExplorer({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const page = await loadPage(Promise.resolve(sp), { previous: true });
  const { current, previous, filters, tags } = page;
  const rows = explorerRows(current, previous, filters.q);
  const change = (c: number | null, p: number | null | undefined) => {
    const d = delta(c, p ?? null);
    return d == null ? null : <div className="delta"><span className={d > 0 ? "up-good" : "down-bad"}>{signedPct(d)}</span></div>;
  };

  return (
    <>
      <ReportHeader page={page} sp={sp} title="Product explorer" exportReport="product-explorer" searchPlaceholder="Filter by product, SKU, ASIN or category"
        sub="Every product's sales, traffic, conversion, ads and stock side by side, with the change against the previous period. Click a product for its full history." />
      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th className="left">Product</th><th className="left">Marketplace</th><th>Sales</th><th>Units</th><th>Sessions</th><th>Conversion</th><th>Buy Box</th>
                <th>Ad spend</th><th>Ad sales</th><th>TACoS</th><th>Organic share</th><th>Net profit</th><th>Days of stock</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td className="left wrap">
                    <Link href={`/product-explorer/${encodeURIComponent(r.key)}?${new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string" && e[0] !== "q"))}`}>{r.product.title}</Link>
                    <div className="muted">{r.product.sku} · {r.product.listingId}</div>
                    <TagChips tags={tagsOf(tags, "product", r.product.sku)} />
                  </td>
                  <td className="left">{MARKETPLACE_LABEL[r.product.marketplace]}</td>
                  <td>{fmtKind(r.k.revenue, "money")}{change(r.k.revenue, r.prev?.revenue)}</td>
                  <td>{fmtKind(r.k.units, "count")}{change(r.k.units, r.prev?.units)}</td>
                  <td>{r.k.sessions ? fmtKind(r.k.sessions, "count") : <span className="muted">n/a</span>}</td>
                  <td>{fmtKind(r.k.sessionCvr, "pct")}</td>
                  <td>{r.product.buyBoxPct == null ? <span className="muted">n/a</span> : fmtKind(r.product.buyBoxPct, "pct")}</td>
                  <td>{fmtKind(r.k.spend, "money")}</td>
                  <td>{fmtKind(r.k.adSales, "money")}</td>
                  <td>{fmtKind(r.k.tacos, "pct")}</td>
                  <td>{fmtKind(r.k.revenue ? r.k.organicSales / r.k.revenue : null, "pct")}</td>
                  <td>{fmtKind(r.k.netProfit, "money")}</td>
                  <td>{r.daysOfCover == null ? <span className="muted">n/a</span> : Math.round(r.daysOfCover)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="muted">No products yet. Connect a store or upload reports on Stores &amp; sync.</p>}
        </div>
      </div>
    </>
  );
}

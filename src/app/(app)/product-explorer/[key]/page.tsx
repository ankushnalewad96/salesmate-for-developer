import Link from "next/link";
import { notFound } from "next/navigation";
import { TrendChart } from "@/components/Charts";
import { GRAN_OPTIONS, hrefWith, KpiTiles, ParamTabs, ReportHeader, type SP } from "@/components/ReportParts";
import { fmtKind, MARKETPLACE_LABEL } from "@/lib/format";
import { computeKpis } from "@/lib/kpi";
import { loadPage } from "@/lib/page-data";
import { campaignReport, isGranularity, searchTermReport } from "@/lib/reports";
import { forProduct, inventoryPlan, isRetailMetric, RETAIL_METRICS, retailTrend, scpReport, STOCK_LABEL, STOCK_TONE } from "@/lib/retail";
import { scpView } from "@/lib/services/brand-analytics";

const TREND_METRICS = ["revenue", "units", "sessions", "sessionCvr", "organicSales", "tacos", "netProfit"] as const;

export default async function ProductDetail({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<SP> }) {
  const key = decodeURIComponent((await params).key);
  const sp = await searchParams;
  const page = await loadPage(Promise.resolve(sp), { previous: true });
  const { filters } = page;
  const cur = forProduct(page.current, key);
  const prev = page.previous ? forProduct(page.previous, key) : null;
  const product = cur.products[0];
  if (!product) notFound();
  const path = `/product-explorer/${encodeURIComponent(key)}`;
  const g = isGranularity(sp.g) ? sp.g : filters.days === 0 || filters.days > 60 ? "W" : "D";
  const metric = isRetailMetric(sp.metric) ? sp.metric : "revenue";
  const k = computeKpis(cur);
  const p = prev ? computeKpis(prev) : null;
  const stock = inventoryPlan(cur)[0];
  const terms = searchTermReport(cur, prev).slice(0, 10);
  const camps = campaignReport(cur, prev).filter((c) => c.m.impressions || c.m.spend);
  const scp = product.marketplace === "amazon" ? await scpView(page.db, page.workspace.id) : null;
  const search = scp ? scpReport(scp.rows, scp.prevRows, cur.products).find((r) => r.asin === product.listingId) : undefined;
  const tile = (m: (typeof TREND_METRICS)[number] | "orders" | "spend" | "adSales") =>
    m in RETAIL_METRICS
      ? { label: RETAIL_METRICS[m as keyof typeof RETAIL_METRICS].label, cur: k[m], prev: p?.[m] ?? null, kind: RETAIL_METRICS[m as keyof typeof RETAIL_METRICS].kind, goodWhen: RETAIL_METRICS[m as keyof typeof RETAIL_METRICS].goodWhen }
      : { label: m === "spend" ? "Ad spend" : m === "adSales" ? "Ad sales" : "Orders", cur: k[m], prev: p?.[m] ?? null, kind: m === "orders" ? ("count" as const) : ("money" as const), goodWhen: m === "spend" ? ("down" as const) : ("up" as const) };

  return (
    <>
      <p className="muted"><Link href={hrefWith("/product-explorer", sp, {})}>← Product explorer</Link></p>
      <ReportHeader page={page} sp={sp} title={product.title} sub={<>{MARKETPLACE_LABEL[product.marketplace]} · SKU {product.sku} · {product.listingId} {product.category && <>· {product.category}</>} · Price {fmtKind(product.price, "money")}</>} />
      <KpiTiles tiles={[tile("revenue"), tile("units"), tile("orders"), tile("sessions"), tile("sessionCvr"), tile("spend"), tile("adSales"), tile("tacos"), tile("organicSales"), tile("netProfit")]} />

      <div className="card">
        <div className="card-head">
          <h2>{RETAIL_METRICS[metric].label} over time</h2>
          <ParamTabs path={path} sp={sp} param="g" options={GRAN_OPTIONS} current={g} label="Granularity" />
        </div>
        <ParamTabs path={path} sp={sp} param="metric" options={TREND_METRICS.map((m) => [m, RETAIL_METRICS[m].label])} current={metric} label="Metric" />
        <TrendChart data={retailTrend(cur, g)} metric={metric} label={RETAIL_METRICS[metric].label} kind={RETAIL_METRICS[metric].kind} granularity={g} />
      </div>

      <div className="split">
        <div className="card">
          <h2>Stock</h2>
          {stock && (
            <table>
              <tbody>
                <tr><td>Status</td><td><span className={`status ${STOCK_TONE[stock.status]}`}>{STOCK_LABEL[stock.status]}</span></td></tr>
                <tr><td>On hand / inbound</td><td>{fmtKind(product.stock, "count")} / {fmtKind(product.inboundStock, "count")}</td></tr>
                <tr><td>Selling per day</td><td>{stock.avgDailyUnits.toFixed(1)}</td></tr>
                <tr><td>Days of stock</td><td>{stock.daysOfCover == null ? "n/a" : Math.round(stock.daysOfCover)}</td></tr>
                <tr><td>Runs out around</td><td>{stock.stockOutDate ?? "n/a"}</td></tr>
                <tr><td>Suggested reorder</td><td>{fmtKind(stock.reorderQty, "count")} units</td></tr>
                <tr><td>Buy Box</td><td>{product.buyBoxPct == null ? "n/a" : fmtKind(product.buyBoxPct, "pct")}</td></tr>
              </tbody>
            </table>
          )}
        </div>
        <div className="card">
          <h2>Search funnel {scp?.period && <span className="muted">({scp.period.from} to {scp.period.to})</span>}</h2>
          {search ? (
            <table>
              <tbody>
                <tr><td>Impressions in search</td><td>{fmtKind(search.impressions, "count")}</td></tr>
                <tr><td>Clicks (CTR)</td><td>{fmtKind(search.clicks, "count")} ({fmtKind(search.ctr, "pct")})</td></tr>
                <tr><td>Cart adds</td><td>{fmtKind(search.cartAdds, "count")} ({fmtKind(search.cartRate, "pct")} of clicks)</td></tr>
                <tr><td>Purchases (conversion)</td><td>{fmtKind(search.purchases, "count")} ({fmtKind(search.cvr, "pct")})</td></tr>
                <tr><td>Search sales</td><td>{fmtKind(search.sales, "money")}</td></tr>
              </tbody>
            </table>
          ) : (
            <p className="muted">Upload a Brand Analytics Search Catalog Performance report on <Link href="/stores">Stores &amp; sync</Link> to see how shoppers find this product in search.</p>
          )}
        </div>
      </div>

      <div className="card">
        <h2>Campaigns advertising it</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th className="left">Campaign</th><th>Spend</th><th>Ad sales</th><th>ACoS</th><th>Clicks</th><th>Ad purchases</th></tr></thead>
            <tbody>
              {camps.map((c) => (
                <tr key={c.key}><td className="left">{c.c.name}</td><td>{fmtKind(c.m.spend, "money")}</td><td>{fmtKind(c.m.adSales, "money")}</td><td>{fmtKind(c.m.acos, "pct")}</td><td>{fmtKind(c.m.clicks, "count")}</td><td>{fmtKind(c.m.adOrders, "count")}</td></tr>
              ))}
            </tbody>
          </table>
          {!camps.length && <p className="muted">No ad activity for this product in the period.</p>}
        </div>
      </div>

      <div className="card">
        <h2>Top search terms</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th className="left">Search term</th><th>Spend</th><th>Ad sales</th><th>ACoS</th><th>Clicks</th><th>Ad purchases</th><th className="left">Signal</th></tr></thead>
            <tbody>
              {terms.map((t) => (
                <tr key={t.key}><td className="left">{t.term}</td><td>{fmtKind(t.m.spend, "money")}</td><td>{fmtKind(t.m.adSales, "money")}</td><td>{fmtKind(t.m.acos, "pct")}</td><td>{fmtKind(t.m.clicks, "count")}</td><td>{fmtKind(t.m.adOrders, "count")}</td><td className="left">{t.signal ?? ""}</td></tr>
              ))}
            </tbody>
          </table>
          {!terms.length && <p className="muted">No search term data for this product in the period.</p>}
        </div>
      </div>
    </>
  );
}

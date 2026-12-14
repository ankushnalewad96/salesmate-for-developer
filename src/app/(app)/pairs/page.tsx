import Link from "next/link";
import { Delta, MetricTiles, ParamTabs, ReportHeader, type SP } from "@/components/ReportParts";
import { fmtKind, MARKETPLACE_LABEL } from "@/lib/format";
import { adMetrics } from "@/lib/kpi";
import { loadPage } from "@/lib/page-data";
import { METRICS, pairsReport, type MetricKey, type PairVerdict } from "@/lib/reports";

const COLS: MetricKey[] = ["clicks", "spend", "adOrders", "adSales", "cvr", "acos"];
const TABS: [PairVerdict | "all", string][] = [["all", "All pairs"], ["good", "Good pairs"], ["bad", "Bad pairs"], ["watch", "Watch"]];

export default async function Pairs({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const page = await loadPage(Promise.resolve(sp), { previous: true });
  const { current, previous, filters } = page;
  const target = Math.min(1, Math.max(0.05, Number(sp.target) / 100 || 0.25));
  const all = pairsReport(current, previous, filters.q, target);
  const tab = (TABS.find(([k]) => k === sp.v)?.[0] ?? "all") as PairVerdict | "all";
  const rows = tab === "all" ? all : all.filter((r) => r.verdict === tab);
  const good = all.filter((r) => r.verdict === "good");
  const bad = all.filter((r) => r.verdict === "bad");
  const sum = (xs: typeof all, k: "spend" | "adSales") => xs.reduce((s, r) => s + r.m[k], 0);
  const ads = current.ads.filter((r) => r.sku);

  return (
    <>
      <ReportHeader page={page} sp={sp} title="Good & bad pairs" exportReport="pairs" allowed={["amazon", "flipkart"]} searchPlaceholder="Filter by product or search term"
        sub={<>Every product and search term combination your ads ran on. Scale the good pairs, negate the bad ones. Target ACoS {(target * 100).toFixed(0)}%.</>} />
      <div className="tiles">
        <div className="tile"><div className="label">Good pairs</div><div className="value">{good.length}</div><div className="delta">{fmtKind(sum(good, "adSales"), "money")} ad sales</div></div>
        <div className="tile"><div className="label">Bad pairs</div><div className="value">{bad.length}</div><div className="delta">{fmtKind(sum(bad, "spend"), "money")} spend wasted</div></div>
        <div className="tile"><div className="label">Pairs tracked</div><div className="value">{all.length}</div><div className="delta">{new Set(all.map((r) => r.sku)).size} products</div></div>
      </div>
      <MetricTiles m={adMetrics(ads)} prev={previous ? adMetrics(previous.ads.filter((r) => r.sku)) : null} metrics={["spend", "adSales", "acos", "cvr"]} />

      <div className="card">
        <div className="card-head">
          <ParamTabs path="/pairs" sp={sp} param="v" label="Pair type"
            options={TABS.map(([k, label]) => [k, `${label} (${k === "all" ? all.length : all.filter((r) => r.verdict === k).length})`])} current={tab} />
          <form method="get" className="inline-form">
            {Object.entries(sp).filter(([k]) => k !== "target").map(([k, v]) => <input key={k} type="hidden" name={k} value={String(v)} />)}
            <label>Target ACoS % <input name="target" type="number" min={5} max={100} defaultValue={Math.round(target * 100)} style={{ width: 70 }} /></label>
            <button className="btn secondary">Apply</button>
          </form>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th className="left">Product</th><th className="left">Search term</th><th className="left">Marketplace</th><th className="left">Verdict</th>
                {COLS.map((c) => <th key={c}>{METRICS[c].label}</th>)}
                <th>ACoS change</th><th>Campaigns</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 500).map((r) => (
                <tr key={r.key}>
                  <td className="left wrap">{r.title}<div className="muted">{r.sku}{r.asin ? ` · ${r.asin}` : ""}</div></td>
                  <td className="left">{r.term}</td>
                  <td className="left">{MARKETPLACE_LABEL[r.mp]}</td>
                  <td className="left">
                    <span className={`status ${r.verdict === "good" ? "good" : r.verdict === "bad" ? "critical" : ""}`}>{r.verdict === "good" ? "Good: scale" : r.verdict === "bad" ? "Bad: negate" : "Watch"}</span>
                    <div className="muted">{r.reason}</div>
                  </td>
                  {COLS.map((c) => <td key={c}>{fmtKind(r.m[c], METRICS[c].kind)}</td>)}
                  <td><Delta cur={r.m.acos} prev={r.prev?.acos ?? null} goodWhen="down" /></td>
                  <td>{r.campaigns}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="muted">{all.length ? "No pairs of this type in this period." : "No product-level ad data in this period. Upload the Advertised product and Search term reports, or connect the Ads API under Stores & sync."}</p>}
          {rows.length > 500 && <p className="muted">Showing the first 500 by spend. Export CSV for all {rows.length}.</p>}
        </div>
        {bad.length > 0 && <p className="muted">To negate bad pairs automatically, turn on the &quot;Negate zero-order search terms&quot; rule under <Link href="/automation">Automation rules</Link>.</p>}
      </div>
    </>
  );
}

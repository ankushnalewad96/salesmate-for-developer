import { PeriodPicker, UploadGuide } from "@/components/BrandAnalyticsParts";
import { hrefWith, type SP } from "@/components/ReportParts";
import { requireContext } from "@/lib/auth/session";
import { fmtKind, signedPct } from "@/lib/format";
import { sqpFunnel, sqpReport, SQP_SIGNAL_HELP, type SqpSignal } from "@/lib/retail";
import { sqpView } from "@/lib/services/brand-analytics";
import Link from "next/link";

const str = (v: SP[string]) => (typeof v === "string" ? v : "");
const SIGNALS = Object.keys(SQP_SIGNAL_HELP) as SqpSignal[];
const SIGNAL_TONE: Record<SqpSignal, string> = { "Visibility gap": "warning", "Click gap": "serious", "Conversion gap": "critical", Winning: "good" };

export default async function SearchQueryPerformance({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const { db, workspace } = await requireContext();
  const v = await sqpView(db, workspace.id, str(sp.period), str(sp.scope));
  const q = str(sp.q);
  const signal = SIGNALS.find((s) => s === sp.signal) ?? null;
  const all = sqpReport(v.rows, v.prevRows, q);
  const rows = signal ? all.filter((r) => r.signal === signal) : all;
  const funnel = sqpFunnel(v.rows);
  const prevFunnel = v.prevRows ? sqpFunnel(v.prevRows) : null;
  const shareCell = (s: number | null) => (
    <div className="bar-cell"><span className="bar" style={{ width: `${Math.round(Math.min(1, s ?? 0) * 60)}px` }} />{fmtKind(s, "pct")}</div>
  );

  return (
    <>
      <div className="report-head">
        <div>
          <h1>Search query performance</h1>
          <p className="sub">For each search query: how many shoppers searched, and your brand&apos;s share of impressions, clicks, cart adds and purchases against the whole market.{v.scope && <> {v.scope}.</>}</p>
        </div>
        {v.period && <div className="report-actions"><a className="btn secondary" href={hrefWith("/api/export/search-query", sp, {})} download>Export CSV</a></div>}
      </div>
      {!v.period ? (
        <UploadGuide report="Search Query Performance" steps={[
          "Seller Central → Brands → Brand Analytics → Search Query Performance.",
          "Choose Brand view (or ASIN view), Reporting range: Weekly, and the week.",
          "Click Generate Download → Download Center → download the .csv.",
        ]} />
      ) : (
        <>
          <PeriodPicker {...v} q={q} placeholder="Filter search queries" />
          <div className="card">
            <h2>Your share of the search funnel</h2>
            <p className="sub">Across all {v.rows.length} queries in the report. A share that falls from one step to the next shows where shoppers leave you for competitors.</p>
            <div className="funnel">
              {funnel.map((f, i) => {
                const prev = prevFunnel?.[i]?.share ?? null;
                return [
                  <div key={`${f.stage}-l`}>{f.stage}</div>,
                  <div key={`${f.stage}-b`} className="track" title={`${fmtKind(f.brand, "count")} of ${fmtKind(f.market, "count")}`}><span style={{ width: `${Math.min(100, (f.share ?? 0) * 100)}%` }} /></div>,
                  <div key={`${f.stage}-v`}>{fmtKind(f.share, "pct")}{prev != null && f.share != null && <div className="muted">{signedPct((f.share - prev) / (prev || 1))}</div>}</div>,
                ];
              })}
            </div>
          </div>
          <div className="card">
            <div className="seg seg-sm" role="group" aria-label="Signal">
              <Link aria-current={signal == null ? "true" : undefined} href={hrefWith("/search-query", sp, { signal: null })}>All ({all.length})</Link>
              {SIGNALS.map((s) => (
                <Link key={s} aria-current={signal === s ? "true" : undefined} href={hrefWith("/search-query", sp, { signal: s })} title={SQP_SIGNAL_HELP[s]}>{s} ({all.filter((r) => r.signal === s).length})</Link>
              ))}
            </div>
            {signal && <p className="sub">{SQP_SIGNAL_HELP[signal]}</p>}
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th className="left">Search query</th><th className="left">Signal</th><th>Search volume</th><th>Impression share</th><th>Click share</th><th>Cart add share</th><th>Purchase share</th><th>Purchase share before</th>
                    <th>Your CTR</th><th>Market CTR</th><th>Your conversion</th><th>Market conversion</th><th>Your purchases</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.query}>
                      <td className="left wrap">{r.query}</td>
                      <td className="left">{r.signal && <span className={`status ${SIGNAL_TONE[r.signal]}`} title={SQP_SIGNAL_HELP[r.signal]}>{r.signal}</span>}</td>
                      <td>{fmtKind(r.volume, "count")}</td>
                      <td>{shareCell(r.share.impressions)}</td>
                      <td>{shareCell(r.share.clicks)}</td>
                      <td>{shareCell(r.share.cartAdds)}</td>
                      <td>{shareCell(r.share.purchases)}</td>
                      <td className="muted">{fmtKind(r.prevPurchaseShare, "pct")}</td>
                      <td>{fmtKind(r.brandCtr, "pct")}</td>
                      <td className="muted">{fmtKind(r.marketCtr, "pct")}</td>
                      <td>{fmtKind(r.brandCvr, "pct")}</td>
                      <td className="muted">{fmtKind(r.marketCvr, "pct")}</td>
                      <td>{fmtKind(r.purchases.brand, "count")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && <p className="muted">No queries match.</p>}
            </div>
          </div>
        </>
      )}
    </>
  );
}

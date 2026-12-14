import Link from "next/link";
import type { BaPeriod } from "@/lib/services/brand-analytics";

const fmt = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const periodText = (p: { from: string; to: string }) => `${fmt(p.from)} – ${fmt(p.to)}`;

/** Week/month and brand/ASIN picker for Brand Analytics pages (plain GET form). */
export function PeriodPicker({ periods, scopes, period, scope, previous, q, placeholder }: { periods: BaPeriod[]; scopes: string[]; period: BaPeriod | null; scope: string; previous: BaPeriod | null; q: string; placeholder: string }) {
  return (
    <form className="period-select" method="get">
      <label>
        Period{" "}
        <select name="period" defaultValue={period?.id}>
          {periods.map((p) => <option key={p.id} value={p.id}>{periodText(p)}</option>)}
        </select>
      </label>
      {scopes.length > 1 && (
        <label>
          View{" "}
          <select name="scope" defaultValue={scope}>
            {scopes.map((s) => <option key={s} value={s}>{s || "Default"}</option>)}
          </select>
        </label>
      )}
      <input name="q" defaultValue={q} placeholder={placeholder} aria-label={placeholder} />
      <button className="btn secondary">Show</button>
      <span className="muted">{previous ? <>Compared with {periodText(previous)}</> : "Upload the period before this one to see changes."}</span>
    </form>
  );
}

export function UploadGuide({ report, steps }: { report: string; steps: string[] }) {
  return (
    <div className="card empty-guide">
      <h2>Upload your {report} report</h2>
      <p>This comes from Amazon Brand Analytics, which needs Brand Registry. Download it from Seller Central, then upload it on <Link href="/stores">Stores &amp; sync</Link> in your Amazon store (the report type is detected automatically).</p>
      <ol>{steps.map((s) => <li key={s}>{s}</li>)}</ol>
      <p className="muted">Upload one file per week (or month). Each upload adds a period you can pick and compare.</p>
    </div>
  );
}

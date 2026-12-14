import { delta } from "@/lib/kpi";
import { signedPct } from "@/lib/format";

/**
 * `goodWhen` says which direction is good for this metric (ACoS falling is good,
 * sales falling is bad) so the delta is colored by meaning, not by sign.
 */
export function KpiTile({ label, value, current, previous, goodWhen = "up", hint }: { label: string; value: string; current: number | null; previous: number | null; goodWhen?: "up" | "down"; hint?: string }) {
  const d = delta(current, previous);
  const dir = d == null || Math.abs(d) < 0.0005 ? null : d > 0 ? "up" : "down";
  const cls = dir == null ? "" : `${dir}-${dir === goodWhen ? "good" : "bad"}`;
  return (
    <div className="tile">
      <div className="label">
        <span>{label}</span>
        {hint && <span title={hint} aria-label={hint}>ⓘ</span>}
      </div>
      <div className="value">{value}</div>
      <div className="delta">
        {d == null ? "no prior data" : (
          <>
            <span className={cls}>{dir === "up" ? "▲" : dir === "down" ? "▼" : ""} {signedPct(d)}</span> vs previous period
          </>
        )}
      </div>
    </div>
  );
}

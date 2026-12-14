import type { HeatCell } from "@/lib/kpi";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// Sequential blue ramp (light = low ROAS, dark = high ROAS).
const RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];

export function RoasHeatmap({ cells }: { cells: HeatCell[] }) {
  const values = cells.map((c) => c.roas ?? 0);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const color = (v: number) => RAMP[Math.min(RAMP.length - 1, Math.floor(((v - min) / (max - min || 1)) * RAMP.length))];
  return (
    <div>
      <div className="legend">
        ROAS by hour (IST): <span>{min.toFixed(1)}x</span>
        <span className="ramp" />
        <span>{max.toFixed(1)}x</span>
      </div>
      <div className="heatmap" role="table" aria-label="ROAS by day of week and hour">
        <div />
        {Array.from({ length: 24 }, (_, h) => (
          <div key={h} className="hlabel">{h % 3 === 0 ? h : ""}</div>
        ))}
        {DOW.map((d, dow) => (
          <div key={d} style={{ display: "contents" }} role="row">
            <div className="dlabel">{d}</div>
            {cells
              .filter((c) => c.dow === dow)
              .map((c) => (
                <div
                  key={c.hour}
                  className="cell"
                  role="cell"
                  style={{ background: color(c.roas ?? 0) }}
                  title={`${d} ${c.hour}:00–${c.hour + 1}:00 · ROAS ${(c.roas ?? 0).toFixed(2)}x · spend ₹${Math.round(c.spend).toLocaleString("en-IN")} · ad sales ₹${Math.round(c.adSales).toLocaleString("en-IN")}`}
                />
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}

import { fmtKind } from "@/lib/format";
import { MetricTiles, ParamTabs, ReportHeader, type SP } from "@/components/ReportParts";
import { adMetrics } from "@/lib/kpi";
import { loadPage } from "@/lib/page-data";
import { HEAT_METRICS, METRICS, WEEKDAYS, weekdayHeatmap, type HeatMetric } from "@/lib/reports";

const isHeat = (v: unknown): v is HeatMetric => typeof v === "string" && (HEAT_METRICS as readonly string[]).includes(v);
const LABEL: Record<HeatMetric, string> = { impressions: "Impressions", clicks: "Clicks", acos: "ACoS", roas: "ROAS", adSales: "Sales", spend: "Ad spend", adOrders: "Conversions" };
const OPTIONS = HEAT_METRICS.map((m) => [m, LABEL[m]] as [string, string]);
const wk = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

function Grid({ data, metric }: { data: ReturnType<typeof weekdayHeatmap>; metric: HeatMetric }) {
  const all = [...data.weeks.flatMap((w) => w.values)].filter((v): v is number => v != null);
  const min = Math.min(...all);
  const max = Math.max(...all);
  // Darker = better: for ACoS a low value is good, so the ramp is reversed.
  const shade = (v: number | null) => {
    if (v == null || !all.length) return undefined;
    let t = max > min ? (v - min) / (max - min) : 0.5;
    if (metric === "acos") t = 1 - t;
    const pctDark = Math.round(8 + t * 82);
    return { background: `color-mix(in oklab, var(--seq-700) ${pctDark}%, var(--seq-100))`, color: pctDark > 50 ? "#fff" : "#191919" };
  };
  const kind = METRICS[metric].kind;
  return (
    <div className="table-wrap">
      <table className="heat">
        <thead>
          <tr><th className="left">Week of</th>{WEEKDAYS.map((d) => <th key={d}>{d}</th>)}</tr>
        </thead>
        <tbody>
          {data.weeks.map((w) => (
            <tr key={w.week}>
              <td className="left muted">{wk(w.week)}</td>
              {w.values.map((v, i) => (
                <td key={i} style={shade(v)} title={`${WEEKDAYS[i]}, week of ${wk(w.week)}: ${fmtKind(v, kind)}`}>{v == null ? "NA" : fmtKind(v, kind, true)}</td>
              ))}
            </tr>
          ))}
          <tr className="totals">
            <td className="left">All weeks</td>
            {data.total.map((v, i) => <td key={i}>{v == null ? "NA" : fmtKind(v, kind, true)}</td>)}
          </tr>
        </tbody>
      </table>
      <div className="heat-legend muted">
        <span>{metric === "acos" ? "Highest" : "Lowest"}</span>
        <i />
        <span>{metric === "acos" ? "Lowest" : "Highest"}</span>
      </div>
    </div>
  );
}

export default async function Heatmaps({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const page = await loadPage(Promise.resolve(sp), { previous: true });
  const { current, previous, filters } = page;
  const left = isHeat(sp.m1) ? sp.m1 : "impressions";
  const right = isHeat(sp.m2) ? sp.m2 : "acos";

  return (
    <>
      <ReportHeader page={page} sp={sp} title="Heatmaps" allowed={["amazon", "flipkart"]}
        sub="Which weekdays your ads perform best, week by week. Darker cells are better." />
      <MetricTiles m={adMetrics(current.ads)} prev={previous ? adMetrics(previous.ads) : null} metrics={["acos", "adSales", "spend", "impressions", "cpc", "adOrders"]} />
      <div className="grid2">
        {([["m1", left], ["m2", right]] as const).map(([param, metric]) => (
          <div className="card" key={param}>
            <ParamTabs path="/heatmaps" sp={sp} param={param} options={OPTIONS} current={metric} label="Heatmap metric" />
            <Grid data={weekdayHeatmap(current.ads, filters.range, metric)} metric={metric} />
          </div>
        ))}
      </div>
      <p className="muted">Hour-of-day heatmaps need hourly ad data (Amazon Marketing Stream through the Ads API). Report uploads are daily, so they show weekday patterns.</p>
    </>
  );
}

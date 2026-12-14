import { atLeast } from "@/lib/roles";
import { tagAction } from "@/app/actions/workspace";
import { MultiTrendChart } from "@/components/Charts";
import { fmtKind } from "@/lib/format";
import { Delta, GRAN_OPTIONS, MetricTiles, ParamTabs, ReportHeader, TagBar, TagChips, TotalsRow, metricOptions, type SP } from "@/components/ReportParts";
import { daysBetween } from "@/lib/dates";
import { adMetrics } from "@/lib/kpi";
import { MARKETPLACE_LABEL } from "@/lib/format";
import { loadPage } from "@/lib/page-data";
import { METRICS, campaignReport, isGranularity, isMetric, topTrend, type MetricKey } from "@/lib/reports";
import { tagsOf } from "@/lib/services/tags";

const COLS: MetricKey[] = ["impressions", "clicks", "ctr", "cpc", "spend", "adSales", "adOrders", "cvr", "acos", "roas"];

export default async function Campaigns({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const page = await loadPage(Promise.resolve(sp), { previous: true });
  const { current, previous, filters, tags } = page;
  const metric = isMetric(sp.metric) ? sp.metric : "spend";
  const g = isGranularity(sp.g) ? sp.g : filters.days === 0 || filters.days > 60 ? "W" : "D";
  const days = daysBetween(filters.range);
  const rows = campaignReport(current, previous, filters.q);
  const total = adMetrics(current.ads.filter((a) => rows.some((r) => r.key === a.campaignId)));
  const prevTotal = previous ? adMetrics(previous.ads.filter((a) => rows.some((r) => r.key === a.campaignId))) : null;
  const top5 = rows.filter((r) => r.m.spend > 0).slice(0, 5);
  const def = METRICS[metric];

  return (
    <>
      <ReportHeader page={page} sp={sp} title="Campaigns" exportReport="campaigns" allowed={["amazon", "flipkart"]} searchPlaceholder="Filter campaigns"
        sub="Sponsored Products, Brands and Display on Amazon; Product Listing and Display Ads on Flipkart." />
      <MetricTiles m={total} prev={prevTotal} metrics={["spend", "adSales", "acos", "roas", "clicks", "cpc"]} />

      {top5.length > 0 && (
        <div className="card">
          <div className="card-head">
            <h2>{def.label} by campaign</h2>
            <ParamTabs path="/campaigns" sp={sp} param="g" options={GRAN_OPTIONS} current={g} label="Granularity" />
          </div>
          <ParamTabs path="/campaigns" sp={sp} param="metric" options={metricOptions(["spend", "adSales", "acos", "roas", "clicks", "impressions", "adOrders"])} current={metric} label="Metric" />
          <MultiTrendChart data={topTrend(current.ads, filters.range, g, (r) => r.campaignId, top5.map((r) => r.key), metric)} series={top5.map((r) => ({ key: r.key, label: r.c.name }))} kind={def.kind} granularity={g} />
        </div>
      )}

      <form action={tagAction} className="card">
        <h2>Campaign performance</h2>
        <TagBar entityType="campaign" tags={tags.all} noun="campaigns" readOnly={!atLeast(page.workspace.role, "member")} />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th aria-label="Select" /><th className="left">Campaign</th><th className="left">Marketplace</th><th className="left">Type</th><th>Budget/day</th><th>Budget used</th>
                {COLS.map((c) => <th key={c}>{METRICS[c].label}</th>)}
                <th>Spend change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ key, c, m, prev }) => (
                <tr key={key}>
                  <td><input type="checkbox" name="key" value={c.id} aria-label={`Select ${c.name}`} /></td>
                  <td className="left">
                    {c.name}
                    <TagChips tags={tagsOf(tags, "campaign", c.id)} />
                    {c.state === "paused" && <span className="muted"> (paused)</span>}
                  </td>
                  <td className="left">{MARKETPLACE_LABEL[c.marketplace]}</td>
                  <td className="left"><span className="chip">{c.type}</span></td>
                  <td>{c.dailyBudget ? fmtKind(c.dailyBudget, "money") : "n/a"}</td>
                  <td>{c.dailyBudget ? fmtKind(m.spend / days / c.dailyBudget, "pct") : "n/a"}</td>
                  {COLS.map((k) => <td key={k}>{fmtKind(m[k], METRICS[k].kind)}</td>)}
                  <td><Delta cur={m.spend} prev={prev?.spend ?? null} goodWhen="down" /></td>
                </tr>
              ))}
              {rows.length > 0 && <TotalsRow m={total} cols={COLS} leading={6} />}
              {rows.length === 0 && <tr><td colSpan={17} className="muted">No ad campaigns for the selected filters.</td></tr>}
            </tbody>
          </table>
        </div>
      </form>
    </>
  );
}

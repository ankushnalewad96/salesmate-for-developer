import { Suspense } from "react";
import { FilterBar } from "@/components/FilterBar";
import { RoasHeatmap } from "@/components/Heatmap";
import { groupAds, hourlyHeatmap } from "@/lib/kpi";
import { inr, inr2, MARKETPLACE_LABEL, num, pct, x2 } from "@/lib/format";
import { loadPage, type SearchParams } from "@/lib/page-data";

export default async function Campaigns({ searchParams }: { searchParams: SearchParams }) {
  const { filters, current, rangeLabel } = await loadPage(searchParams);
  const byCampaign = groupAds(current.ads, (r) => r.campaignId);
  const byKeyword = groupAds(current.ads, (r) => r.keywordId);
  const days = filters.days;
  const rows = current.campaigns
    .map((c) => ({ c, m: byCampaign.get(c.id) }))
    .sort((a, b) => (b.m?.spend ?? 0) - (a.m?.spend ?? 0));
  const kwRows = current.keywords
    .map((k) => ({ k, m: byKeyword.get(k.id), c: current.campaigns.find((c) => c.id === k.campaignId)! }))
    .sort((a, b) => (b.m?.spend ?? 0) - (a.m?.spend ?? 0));

  return (
    <>
      <h1>Campaigns</h1>
      <p className="sub">Sponsored Products, Brands and Display on Amazon; Product Listing and Display Ads on Flipkart.</p>
      <Suspense>
        <FilterBar marketplaces={filters.marketplaces} days={filters.days} rangeLabel={rangeLabel} errors={current.errors} allowed={["amazon", "flipkart"]} />
      </Suspense>

      <div className="card">
        <h2>Campaign performance</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Campaign</th><th className="left">Marketplace</th><th className="left">Type</th><th>Budget/day</th><th>Budget used</th><th>Impr.</th><th>Clicks</th><th>CTR</th><th>CPC</th><th>Spend</th><th>Ad sales</th><th>Orders</th><th>CVR</th><th>ACoS</th><th>ROAS</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ c, m }) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td className="left">{MARKETPLACE_LABEL[c.marketplace]}</td>
                  <td className="left"><span className="chip">{c.type}</span></td>
                  <td>{inr(c.dailyBudget)}</td>
                  <td>{pct(m ? m.spend / days / c.dailyBudget : null, 0)}</td>
                  <td>{num(m?.impressions ?? 0)}</td>
                  <td>{num(m?.clicks ?? 0)}</td>
                  <td>{pct(m?.ctr ?? null, 2)}</td>
                  <td>{inr2(m?.cpc ?? null)}</td>
                  <td>{inr(m?.spend ?? 0)}</td>
                  <td>{inr(m?.adSales ?? 0)}</td>
                  <td>{num(m?.adOrders ?? 0)}</td>
                  <td>{pct(m?.cvr ?? null)}</td>
                  <td>{pct(m?.acos ?? null)}</td>
                  <td>{x2(m?.roas ?? null)}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={15} className="muted">No ad campaigns for the selected marketplaces.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h2>Hourly performance</h2>
        <p className="sub">Sample estimate: daily ad reports spread across a typical Indian shopping-hour curve. With live Amazon data this will use hourly Marketing Stream data.</p>
        <RoasHeatmap cells={hourlyHeatmap(current.ads)} />
      </div>

      <div className="card">
        <h2>Keywords & targets</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Keyword</th><th className="left">Match</th><th className="left">Campaign</th><th>Bid</th><th>Clicks</th><th>CPC</th><th>Spend</th><th>Ad sales</th><th>Orders</th><th>ACoS</th></tr>
            </thead>
            <tbody>
              {kwRows.map(({ k, m, c }) => (
                <tr key={k.id}>
                  <td>{k.text}</td>
                  <td className="left">{k.matchType}</td>
                  <td className="left muted">{c.name}</td>
                  <td>{inr2(k.bid)}</td>
                  <td>{num(m?.clicks ?? 0)}</td>
                  <td>{inr2(m?.cpc ?? null)}</td>
                  <td>{inr(m?.spend ?? 0)}</td>
                  <td>{inr(m?.adSales ?? 0)}</td>
                  <td>{num(m?.adOrders ?? 0)}</td>
                  <td>{pct(m?.acos ?? null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

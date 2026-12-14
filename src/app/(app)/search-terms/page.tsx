import { Suspense } from "react";
import { FilterBar } from "@/components/FilterBar";
import { groupAds } from "@/lib/kpi";
import { inr, inr2, MARKETPLACE_LABEL, num, pct } from "@/lib/format";
import { loadPage, type SearchParams } from "@/lib/page-data";
import type { MarketplaceId } from "@/lib/types";

export default async function SearchTerms({ searchParams }: { searchParams: SearchParams }) {
  const { filters, current, rangeLabel } = await loadPage(searchParams);
  const grouped = groupAds(current.ads, (r) => `${r.marketplace}|${r.searchTerm}`);
  const rows = Array.from(grouped, ([key, m]) => {
    const [mp, term] = key.split("|") as [MarketplaceId, string];
    // Label each term so sellers see at a glance where to act.
    const label = m.adOrders === 0 && m.clicks >= 20 ? "Wasted spend" : m.acos != null && m.acos < 0.2 && m.adOrders >= 3 ? "Winner" : null;
    return { mp, term, m, label };
  }).sort((a, b) => b.m.spend - a.m.spend);
  const wasted = rows.filter((r) => r.label === "Wasted spend").reduce((s, r) => s + r.m.spend, 0);

  return (
    <>
      <h1>Search terms</h1>
      <p className="sub">What shoppers actually typed before clicking your ads. {inr(wasted)} went to terms with 20+ clicks and no orders in this period.</p>
      <Suspense>
        <FilterBar marketplaces={filters.marketplaces} days={filters.days} rangeLabel={rangeLabel} errors={current.errors} allowed={["amazon", "flipkart"]} />
      </Suspense>
      <div className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Search term</th><th className="left">Marketplace</th><th className="left">Signal</th><th>Impr.</th><th>Clicks</th><th>CTR</th><th>CPC</th><th>Spend</th><th>Orders</th><th>Ad sales</th><th>CVR</th><th>ACoS</th></tr>
            </thead>
            <tbody>
              {rows.map(({ mp, term, m, label }) => (
                <tr key={`${mp}|${term}`}>
                  <td>{term}</td>
                  <td className="left">{MARKETPLACE_LABEL[mp]}</td>
                  <td className="left">{label === "Wasted spend" ? <span className="status critical">Wasted spend</span> : label === "Winner" ? <span className="status good">Winner</span> : ""}</td>
                  <td>{num(m.impressions)}</td>
                  <td>{num(m.clicks)}</td>
                  <td>{pct(m.ctr, 2)}</td>
                  <td>{inr2(m.cpc)}</td>
                  <td>{inr(m.spend)}</td>
                  <td>{num(m.adOrders)}</td>
                  <td>{inr(m.adSales)}</td>
                  <td>{pct(m.cvr)}</td>
                  <td>{pct(m.acos)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

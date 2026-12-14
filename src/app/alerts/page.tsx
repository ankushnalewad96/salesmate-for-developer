import { Suspense } from "react";
import { FilterBar } from "@/components/FilterBar";
import { buildAlerts } from "@/lib/alerts";
import { MARKETPLACE_LABEL } from "@/lib/format";
import { loadPage, type SearchParams } from "@/lib/page-data";

const LABEL = { critical: "Critical", serious: "Serious", warning: "Warning" } as const;

export default async function Alerts({ searchParams }: { searchParams: SearchParams }) {
  const { filters, current, previous, rangeLabel } = await loadPage(searchParams, { previous: true });
  const alerts = buildAlerts(current, previous!);
  return (
    <>
      <h1>Alerts</h1>
      <p className="sub">Stock-outs, lost Buy Box, sales drops and ACoS spikes compared with the previous period of the same length.</p>
      <Suspense>
        <FilterBar marketplaces={filters.marketplaces} days={filters.days} rangeLabel={rangeLabel} errors={current.errors} />
      </Suspense>
      <div className="card">
        {alerts.length === 0 && <p className="muted"><span className="status good">All clear</span> Nothing needs attention.</p>}
        {alerts.map((a) => (
          <div className="alert" key={a.id}>
            <span className={`status ${a.severity}`}>{LABEL[a.severity]}</span>
            <span className="muted">{MARKETPLACE_LABEL[a.marketplace]}</span>
            <div>
              <strong>{a.title}</strong>
              <div className="muted">{a.detail}</div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

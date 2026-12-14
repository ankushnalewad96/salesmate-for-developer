import { Suspense } from "react";
import { ApplyButton } from "@/components/ApplyButton";
import { FilterBar } from "@/components/FilterBar";
import { getActionLog } from "@/lib/action-log";
import { MARKETPLACE_LABEL } from "@/lib/format";
import { loadPage, type SearchParams } from "@/lib/page-data";
import { DEFAULT_RULES, evaluateAll, RULE_DESCRIPTIONS } from "@/lib/rules";

const fmtVal = (v: string | number | null) => (v == null ? "" : typeof v === "number" ? (Number.isInteger(v) ? `₹${v.toLocaleString("en-IN")}` : `₹${v.toFixed(2)}`) : v);

export default async function Automation({ searchParams }: { searchParams: SearchParams }) {
  const { filters, current, rangeLabel } = await loadPage(searchParams);
  const results = evaluateAll(DEFAULT_RULES, current);
  const log = getActionLog().slice(0, 50);
  const ruleName = new Map(DEFAULT_RULES.map((r) => [r.id, r.name]));

  return (
    <>
      <h1>Automation rules</h1>
      <p className="sub">Each rule looks at the selected period and previews the changes it would make. Nothing changes until you apply, and every change is logged. With sample data, changes are simulated.</p>
      <Suspense>
        <FilterBar marketplaces={filters.marketplaces} days={filters.days} rangeLabel={rangeLabel} errors={current.errors} allowed={["amazon", "flipkart"]} />
      </Suspense>

      {results.map(({ rule, actions }) => (
        <div className="card" key={rule.id}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 16 }}>
            <div>
              <h2 style={{ marginBottom: 4 }}>{rule.name}</h2>
              <div className="muted">{RULE_DESCRIPTIONS[rule.type]}</div>
              <div className="muted" style={{ marginTop: 6, fontSize: 12 }}>
                {Object.entries(rule.params).map(([k, v]) => `${k}: ${v}`).join(" · ")} · {rule.marketplaces.map((m) => MARKETPLACE_LABEL[m]).join(", ")}
              </div>
            </div>
            <ApplyButton ruleId={rule.id} days={filters.days} mp={filters.marketplaces.join(",")} count={actions.length} />
          </div>
          {actions.length > 0 && (
            <details>
              <summary>Preview {actions.length} change{actions.length === 1 ? "" : "s"}</summary>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Target</th><th className="left">Marketplace</th><th className="left">Action</th><th>From</th><th>To</th><th className="left">Why</th></tr>
                  </thead>
                  <tbody>
                    {actions.map((a) => (
                      <tr key={a.entityId}>
                        <td className="wrap">{a.entityName}</td>
                        <td className="left">{MARKETPLACE_LABEL[a.marketplace]}</td>
                        <td className="left">{a.action.replace("_", " ")}</td>
                        <td>{fmtVal(a.from)}</td>
                        <td>{fmtVal(a.to)}</td>
                        <td className="left wrap muted">{a.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </div>
      ))}

      <div className="card">
        <h2>Action log</h2>
        <p className="sub">Latest 50 changes. The full log is at <code>/api/actions</code>.</p>
        {log.length === 0 ? (
          <p className="muted">No changes applied yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>When</th><th className="left">Rule</th><th className="left">Target</th><th className="left">Action</th><th>From</th><th>To</th><th className="left">Status</th></tr>
              </thead>
              <tbody>
                {log.map((e, i) => (
                  <tr key={i}>
                    <td>{new Date(e.appliedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                    <td className="left">{ruleName.get(e.ruleId) ?? e.ruleId}</td>
                    <td className="left wrap">{e.entityName}</td>
                    <td className="left">{e.action.replace("_", " ")}</td>
                    <td>{fmtVal(e.from)}</td>
                    <td>{fmtVal(e.to)}</td>
                    <td className="left muted" title={e.message}>{e.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

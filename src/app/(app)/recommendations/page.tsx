import Link from "next/link";
import { applyRuleAction } from "@/app/actions/workspace";
import { ActionForm } from "@/components/ActionForm";
import { requireContext } from "@/lib/auth/session";
import { MARKETPLACE_LABEL } from "@/lib/format";
import { atLeast } from "@/lib/roles";
import { recommendations } from "@/lib/services/automation";

export const dynamic = "force-dynamic";

const ACTION_LABEL = { set_bid: "Change bid", pause: "Pause", enable: "Switch on", set_budget: "Change budget", add_negative: "Add negative", create_keyword: "New keyword" } as const;
const money = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const val = (v: string | number | null) => (typeof v === "number" ? (Number.isInteger(v) ? money(v) : `₹${v.toFixed(2)}`) : (v ?? ""));

export default async function Recommendations({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { db, workspace } = await requireContext();
  const { kind } = await searchParams;
  const all = await recommendations(db, workspace.id);
  const list = all.filter((r) => !kind || r.kind === kind);
  const canApply = atLeast(workspace.role, "member");
  const saving = all.filter((r) => r.kind === "save").reduce((s, r) => s + r.impact, 0);
  const growth = all.filter((r) => r.kind === "grow").reduce((s, r) => s + r.impact, 0);

  return (
    <>
      <h1>Recommendations</h1>
      <p className="sub">
        Every change your automation rules suggest right now, ranked by estimated impact per month. Apply one at a time, or tune the rules under <Link href="/automation">Automation rules</Link>.
        Estimates use the rule&apos;s lookback period scaled to 30 days.
      </p>
      <div className="tiles">
        <div className="tile"><div className="label">Spend you could save</div><div className="value">{money(saving)}</div><div className="delta">per month, {all.filter((r) => r.kind === "save").length} changes</div></div>
        <div className="tile"><div className="label">Ad sales you could add</div><div className="value">{money(growth)}</div><div className="delta">per month, {all.filter((r) => r.kind === "grow").length} changes</div></div>
        <div className="tile"><div className="label">Total suggestions</div><div className="value">{all.length}</div><div className="delta">from {new Set(all.map((r) => r.rule.id)).size} rules</div></div>
      </div>
      <div className="card">
        <div className="seg seg-sm" role="group" aria-label="Type">
          <Link href="/recommendations" aria-current={!kind ? "true" : undefined}>All</Link>
          <Link href="/recommendations?kind=save" aria-current={kind === "save" ? "true" : undefined}>Save spend</Link>
          <Link href="/recommendations?kind=grow" aria-current={kind === "grow" ? "true" : undefined}>Grow sales</Link>
        </div>
        {list.length === 0 ? (
          <p className="muted">No recommendations right now. They appear when your data shows wasted spend, winners to scale, or budgets to fix. Connect stores or upload reports under Stores &amp; sync if you haven&apos;t yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th className="left">Impact / month</th><th className="left">Change</th><th className="left">On</th><th className="left">Marketplace</th><th>From</th><th>To</th><th className="left">Why</th><th className="left">Rule</th><th /></tr>
              </thead>
              <tbody>
                {list.slice(0, 100).map((r) => (
                  <tr key={`${r.rule.id}:${r.action.entityId}:${r.action.action}`}>
                    <td className="left"><span className={`status ${r.kind === "save" ? "good" : "warning"}`}>{money(r.impact)}</span><div className="muted">{r.kind === "save" ? "saved" : "more sales"}</div></td>
                    <td className="left">{ACTION_LABEL[r.action.action]}</td>
                    <td className="left wrap">{r.action.entityName}</td>
                    <td className="left">{MARKETPLACE_LABEL[r.action.marketplace]}</td>
                    <td>{val(r.action.from)}</td>
                    <td>{val(r.action.to)}</td>
                    <td className="left wrap">{r.action.reason}</td>
                    <td className="left">{r.rule.name}</td>
                    <td>
                      {canApply && (
                        <ActionForm action={applyRuleAction} submit="Apply">
                          <input type="hidden" name="ruleId" value={r.rule.id} />
                          <input type="hidden" name="entityId" value={r.action.entityId} />
                        </ActionForm>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.length > 100 && <p className="muted">Showing the top 100 of {list.length}. Apply a whole rule from Automation rules to do the rest.</p>}
          </div>
        )}
      </div>
    </>
  );
}

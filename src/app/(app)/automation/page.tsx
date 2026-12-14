import { applyRuleAction, updateRuleAction } from "@/app/actions/workspace";
import { ActionForm } from "@/components/ActionForm";
import { requireStaff } from "@/lib/auth/session";
import { MARKETPLACE_LABEL } from "@/lib/format";
import { RULE_DESCRIPTIONS } from "@/lib/rules";
import { previewRule } from "@/lib/services/automation";
import { listRules, recentActions } from "@/lib/services/rules";
import { MARKETPLACES } from "@/lib/types";

const fmtVal = (v: string | number | null) => {
  if (v == null) return "";
  const n = typeof v === "number" ? v : Number(v);
  if (v === "" || !Number.isFinite(n)) return String(v);
  return Number.isInteger(n) ? `₹${n.toLocaleString("en-IN")}` : `₹${n.toFixed(2)}`;
};

const PARAM_LABEL: Record<string, string> = {
  targetAcos: "Target ACoS (0.25 = 25%)",
  minClicks: "Min clicks",
  maxChangePct: "Max change per run (0.2 = 20%)",
  minBid: "Min bid ₹",
  maxBid: "Max bid ₹",
  minSpend: "Min spend ₹",
  maxOrders: "Max orders",
  minOrders: "Min orders",
  maxAcos: "Max ACoS (0.25 = 25%)",
  bidMultiplier: "Bid = CPC ×",
  utilisation: "Budget used ≥ (0.9 = 90%)",
  increasePct: "Increase by (0.2 = 20%)",
  maxBudget: "Max budget ₹",
  minDaysOfCover: "Min days of stock",
  recoverAcos: "Switch back on at ACoS ≤ (0.3 = 30%)",
  quietDays: "Quiet for the last N days",
  decreasePct: "Decrease by (0.2 = 20%)",
  minBudget: "Min budget ₹",
};

export default async function Automation() {
  const { db, workspace } = await requireStaff();
  const rules = await listRules(db, workspace.id);
  const previews = await Promise.all(rules.map((r) => previewRule(db, workspace.id, r)));
  const log = await recentActions(db, workspace.id, 50);

  return (
    <>
      <h1>Automation rules</h1>
      <p className="sub">
        Each rule looks back over its own window and previews the changes it would make. Nothing changes until you apply it, or until you turn on
        auto-apply, which runs the rule after every scheduled sync. Every change is logged below. On sample data, changes are simulated.
      </p>

      {rules.map((rule, i) => {
        const actions = previews[i];
        return (
          <div className="card" key={rule.id}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 16, flexWrap: "wrap" }}>
              <div>
                <h2 style={{ marginBottom: 4 }}>
                  {rule.name} {!rule.enabled && <span className="chip">off</span>} {rule.autoApply && rule.enabled && <span className="chip">auto-apply</span>}
                </h2>
                <div className="muted">{RULE_DESCRIPTIONS[rule.type]}</div>
              </div>
              <ActionForm action={applyRuleAction} submit={`Apply ${actions.length} change${actions.length === 1 ? "" : "s"}`}>
                <input type="hidden" name="ruleId" value={rule.id} />
              </ActionForm>
            </div>

            <details>
              <summary>Settings</summary>
              <ActionForm action={updateRuleAction} submit="Save rule">
                <input type="hidden" name="ruleId" value={rule.id} />
                <div className="form-grid">
                  {Object.entries(rule.params).map(([k, v]) => (
                    <label key={k}>
                      {PARAM_LABEL[k] ?? k}
                      <input name={`param.${k}`} type="number" step="any" defaultValue={v} required />
                    </label>
                  ))}
                  <label>
                    Look back (days)
                    <input name="lookbackDays" type="number" min={3} max={90} defaultValue={rule.lookbackDays} />
                  </label>
                </div>
                <div className="inline-form">
                  <label className="check"><input type="checkbox" name="enabled" defaultChecked={rule.enabled} /> Enabled</label>
                  <label className="check"><input type="checkbox" name="autoApply" defaultChecked={rule.autoApply} /> Auto-apply after each sync</label>
                  {MARKETPLACES.filter((m) => m !== "meesho").map((m) => (
                    <label className="check" key={m}><input type="checkbox" name={`mp.${m}`} defaultChecked={rule.marketplaces.includes(m)} /> {MARKETPLACE_LABEL[m]}</label>
                  ))}
                </div>
              </ActionForm>
            </details>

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
                        <tr key={`${a.marketplace}:${a.entityId}`}>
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
        );
      })}

      <div className="card">
        <h2>Action log</h2>
        <p className="sub">Latest 50 changes. The full log is at <code>/api/actions</code>.</p>
        {log.length === 0 ? (
          <p className="muted">No changes applied yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>When</th><th className="left">Rule</th><th className="left">Target</th><th className="left">Action</th><th>From</th><th>To</th><th className="left">Status</th><th className="left">Run</th></tr>
              </thead>
              <tbody>
                {log.map((e) => (
                  <tr key={e.id}>
                    <td>{e.appliedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                    <td className="left">{e.ruleName}</td>
                    <td className="left wrap">{e.entityName}</td>
                    <td className="left">{e.action.replace("_", " ")}</td>
                    <td>{fmtVal(e.fromValue)}</td>
                    <td>{fmtVal(e.toValue)}</td>
                    <td className="left muted" title={e.message ?? undefined}>{e.status}</td>
                    <td className="left muted">{e.trigger}</td>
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

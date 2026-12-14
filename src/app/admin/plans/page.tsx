import { savePlansAction } from "@/app/actions/admin";
import { ActionForm } from "@/components/ActionForm";
import { PLAN_LIST } from "@/lib/billing/plans";
import { getDb } from "@/lib/db";
import { inr } from "@/lib/format";
import { applyPlanOverrides, getPlanOverrides, planDefaults } from "@/lib/services/billing";

const FIELDS = [
  ["priceInr", "Price (₹ per month, GST extra)"],
  ["workspaces", "Workspaces (clients)"],
  ["stores", "Connected stores"],
  ["seats", "People"],
  ["aiQuestions", "AI questions per month"],
] as const;

export default async function PlansAdmin() {
  const db = await getDb();
  await applyPlanOverrides(db, true);
  const overrides = await getPlanOverrides(db);
  return (
    <>
      <h1>Plans & prices</h1>
      <p className="sub">
        Change what each plan costs and includes. Changes apply to the pricing page, the billing page and plan limits within 30 seconds. New checkouts use the new price; customers already
        subscribed keep their current price until they switch plans. Leave a field as it is to keep the default.
      </p>
      <div className="card">
        <ActionForm action={savePlansAction} submit="Save plans">
          <table>
            <thead>
              <tr>
                <th className="left">Setting</th>
                {PLAN_LIST.map((p) => (
                  <th key={p.id}>{p.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {FIELDS.map(([f, label]) => (
                <tr key={f}>
                  <td className="left">{label}</td>
                  {PLAN_LIST.map((p) => (
                    <td key={p.id}>
                      <input name={`${p.id}.${f}`} type="number" min={0} defaultValue={p[f]} style={{ width: 110 }} aria-label={`${p.name} ${label}`} />
                      <div className="muted">{overrides[p.id]?.[f] != null ? `default ${f === "priceInr" ? inr(planDefaults(p.id)[f]) : planDefaults(p.id)[f]}` : "default"}</div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ActionForm>
      </div>
    </>
  );
}

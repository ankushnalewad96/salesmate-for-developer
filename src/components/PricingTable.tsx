import { FREE_PLAN, PLAN_LIST, TRIAL_DAYS, type PlanId } from "@/lib/billing/plans";

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Plan cards. `action` renders the button for a plan (a sign-up link on the landing page, a checkout form on Billing). */
export function PricingTable({ action, current }: { action: (plan: PlanId) => React.ReactNode; current?: PlanId | "trial" }) {
  return (
    <div className="plans">
      {[FREE_PLAN, ...PLAN_LIST].map((p) => (
        <div key={p.id} className={`plan-card${p.id === "growth" ? " featured" : ""}`}>
          {p.id === "growth" && <span className="plan-badge">Most popular</span>}
          <h3>{p.name}</h3>
          <p className="muted">{p.tagline}</p>
          <div className="plan-price">
            {p.priceInr === 0 ? "₹0" : inr(p.priceInr)}
            <span className="muted">{p.priceInr === 0 ? " forever" : " /month + GST"}</span>
          </div>
          <ul>
            <li>{p.workspaces === 1 ? "1 brand" : `Up to ${p.workspaces} ${p.id === "agency" ? "client accounts" : "brands"}`}</li>
            <li>{p.stores === 1 ? "1 connected marketplace account" : `${p.stores} connected marketplace accounts`}</li>
            <li>{p.seats === 1 ? "Just you" : `${p.seats} team members`}</li>
            <li>AI assistant: {p.aiQuestions.toLocaleString("en-IN")} questions a month</li>
            {p.highlights.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
          {current === p.id ? <span className="status good">Current plan</span> : action(p.id)}
        </div>
      ))}
      <p className="muted plans-note">Every paid plan starts with a {TRIAL_DAYS}-day free trial of Growth. No card needed to start, and you can drop to Free any time.</p>
    </div>
  );
}

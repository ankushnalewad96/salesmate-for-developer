import { cancelSubscriptionAction, chooseFreeAction, refreshBillingAction, subscribeAction } from "@/app/actions/billing";
import { ActionForm } from "@/components/ActionForm";
import { PricingTable } from "@/components/PricingTable";
import { requireStaff } from "@/lib/auth/session";
import { PLANS } from "@/lib/billing/plans";
import { entitlementsForOwner, ownerOf, usageForOwner } from "@/lib/services/billing";

export const dynamic = "force-dynamic";

const STATUS_LABEL = { trialing: "Free trial", active: "Active", past_due: "Payment failed", cancelled: "Cancelled", expired: "Ended" } as const;
const date = (d: Date | null) => (d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "");

export default async function Billing({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const { db, user, workspace } = await requireStaff();
  const { notice } = await searchParams;
  const ownerId = await ownerOf(db, workspace.id);
  const managesOwn = ownerId === user.id;
  // Show the subscription that covers the current workspace; only its owner can change it.
  const ent = await entitlementsForOwner(db, ownerId ?? user.id);
  const usage = await usageForOwner(db, ownerId ?? user.id);

  if (!ent.enabled) {
    return (
      <>
        <h1>Billing</h1>
        <div className="banner">Payments aren&apos;t set up on this server, so every feature is unlocked. Add the Razorpay keys (see /setup) to start charging.</div>
        <PricingTable action={() => null} />
      </>
    );
  }

  const sub = ent.subscription;
  const status = ent.status;
  return (
    <>
      <h1>Billing</h1>
      <p className="sub">One subscription covers every workspace you own: your brands, or your clients if you&apos;re an agency.</p>
      {notice && <div className="banner error">{notice}</div>}
      {!managesOwn && <div className="banner">This workspace is covered by its owner&apos;s subscription. Only the owner can change the plan.</div>}

      <div className="card">
        <div className="billing-summary">
          <div>
            <div className="muted">Plan</div>
            <div className="big">{ent.planId === "trial" ? `Trial (${PLANS.growth.name} features)` : ent.plan.name}</div>
          </div>
          <div>
            <div className="muted">Status</div>
            <span className={`status ${ent.active ? (status === "past_due" ? "warning" : "good") : "critical"}`}>{STATUS_LABEL[status]}</span>
          </div>
          <div>
            <div className="muted">{status === "trialing" ? "Trial ends" : status === "cancelled" ? "Access until" : "Renews"}</div>
            <div>{ent.planId === "free" ? "Never (free)" : date(status === "trialing" ? ent.trialEndsAt : ent.currentPeriodEnd) || "—"}</div>
          </div>
          {sub?.pendingPlan && status !== "active" && (
            <div>
              <div className="muted">Checkout started</div>
              <div>{PLANS[sub.pendingPlan as keyof typeof PLANS]?.name ?? sub.pendingPlan}: finish payment, then refresh</div>
            </div>
          )}
        </div>
        <table style={{ marginTop: 16 }}>
          <thead><tr><th className="left">Usage</th><th>Used</th><th>Included</th></tr></thead>
          <tbody>
            <tr><td className="left">Seller workspaces</td><td>{usage.workspaces}</td><td>{ent.plan.workspaces}</td></tr>
            <tr><td className="left">Connected marketplace accounts</td><td>{usage.stores}</td><td>{ent.plan.stores}</td></tr>
            <tr><td className="left">Team members (incl. invites)</td><td>{usage.seats}</td><td>{ent.plan.seats}</td></tr>
          </tbody>
        </table>
        {managesOwn && sub?.providerSubscriptionId && (
          <div className="inline-form" style={{ marginTop: 12, gap: 12 }}>
            <ActionForm action={refreshBillingAction} submit="Refresh payment status" />
            {(status === "active" || status === "past_due") && <ActionForm action={cancelSubscriptionAction} submit="Cancel subscription" />}
          </div>
        )}
      </div>

      <h2>Plans</h2>
      <PricingTable
        current={status === "active" || status === "cancelled" ? ent.planId : undefined}
        action={(plan) =>
          !managesOwn ? null : plan === "free" ? (
            <ActionForm action={chooseFreeAction} submit="Switch to Free" />
          ) : (
            <ActionForm action={subscribeAction} submit={status === "active" ? `Switch to ${PLANS[plan].name}` : `Choose ${PLANS[plan].name}`}>
              <input type="hidden" name="plan" value={plan} />
            </ActionForm>
          )
        }
      />
      <p className="muted">Payments are handled by Razorpay (UPI AutoPay, cards, net banking). Razorpay emails a receipt after each charge.</p>
    </>
  );
}

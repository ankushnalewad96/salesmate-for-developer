import Link from "next/link";
import { PricingTable } from "@/components/PricingTable";
import { applyPlanOverridesForPublicPage } from "@/lib/services/billing";
import { BRAND } from "@/lib/brand";

export const metadata = { title: `Pricing · ${BRAND}` };

// Re-rendered at most once a minute so plan prices edited in the admin panel show up.
export const revalidate = 60;

export default async function Pricing() {
  await applyPlanOverridesForPublicPage();
  return (
    <main className="mk-section">
      <h1>Pricing</h1>
      <p className="lead">One price per month for all your marketplaces. Upgrade, downgrade or cancel any time.</p>
      <PricingTable action={(plan) => <Link className="btn" href={`/signup?plan=${plan}`}>{plan === "free" ? "Start free" : "Start free trial"}</Link>} />
    </main>
  );
}

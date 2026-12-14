import Link from "next/link";
import { PricingTable } from "@/components/PricingTable";
import { BRAND } from "@/lib/brand";

export const metadata = { title: `Pricing · ${BRAND}` };

export default function Pricing() {
  return (
    <main className="mk-section">
      <h1>Pricing</h1>
      <p className="lead">One price per month for all your marketplaces. Upgrade, downgrade or cancel any time.</p>
      <PricingTable action={(plan) => <Link className="btn" href={`/signup?plan=${plan}`}>Start free trial</Link>} />
    </main>
  );
}

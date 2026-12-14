import Link from "next/link";
import { PricingTable } from "@/components/PricingTable";
import { applyPlanOverridesForPublicPage } from "@/lib/services/billing";
import { demoAction } from "@/app/actions/auth";
import { TRIAL_DAYS } from "@/lib/billing/plans";
import { BRAND } from "@/lib/brand";

export const metadata = { title: `${BRAND}: Amazon, Flipkart and Meesho ads and profit analytics` };

const FEATURES = [
  ["Ads that pay for themselves", "ACoS, TACoS, ROAS, CPC and conversion for every campaign, keyword and search term, compared with the previous period."],
  ["Real profit per product", "Fees, ad spend, returns and your product costs in one number, so you know which SKUs actually make money."],
  ["Automation rules", "Bid toward a target ACoS, pause wasted spend, harvest winning search terms and add negatives. Preview, then apply in one click or on a schedule."],
  ["Weekday heatmaps", "See which weekdays convert, and where spend is wasted, week by week."],
  ["AI assistant", "Ask \"what should I fix this week?\" and get answers with your own numbers: wasted search terms, campaigns to scale, SKUs to reorder."],
  ["Search query performance", "Upload Brand Analytics SQP and SCP reports to see your share of impressions, clicks and purchases for every search query."],
  ["Smart Boards", "Build your own dashboards from numbers, trends and lists, for yourself or each client."],
  ["Alerts before it hurts", "Stock running out, ACoS spikes, lost Buy Box and budget caps, flagged every morning."],
  ["Built for agencies", "Every client in its own workspace, a client overview, team roles and one bill."],
] as const;

const FAQ = [
  ["Do I need Amazon API developer access?", "No. Upload the standard Seller Central and Ads console reports and your dashboard fills in. If you have SP-API and Ads API keys you can connect them for automatic syncing."],
  ["Which marketplaces are supported?", "Amazon.in (Seller Central and Sponsored Products), Flipkart (Seller API and Ads reports) and Meesho (order and inventory exports)."],
  ["Is my data safe?", "Each seller's data lives in its own workspace. Marketplace keys are encrypted (AES-256) before they're stored, and nothing is shared between workspaces."],
  ["How does billing work?", `Start with a ${TRIAL_DAYS}-day free trial, no card needed. Then pay monthly via UPI AutoPay or card through Razorpay. Cancel any time.`],
] as const;

// Re-rendered at most once a minute so plan prices edited in the admin panel show up.
export const revalidate = 60;

export default async function Home() {
  await applyPlanOverridesForPublicPage();
  return (
    <main>
      <section className="mk-hero">
        <h1>Grow marketplace sales without wasting ad spend</h1>
        <p className="lead">
          {BRAND} brings your Amazon, Flipkart and Meesho sales, ads and profit into one dashboard, then automates the bid and budget work that eats your week.
        </p>
        <div className="mk-cta">
          <Link className="btn btn-lg" href="/signup">Start {TRIAL_DAYS}-day free trial</Link>
          <form action={demoAction}>
            <button className="btn secondary btn-lg">See a live demo</button>
          </form>
        </div>
        <p className="muted">No card needed. Works without Amazon API access.</p>
      </section>

      <section id="features" className="mk-section">
        <h2>Everything a seller or agency checks every morning</h2>
        <div className="mk-grid">
          {FEATURES.map(([t, d]) => (
            <div key={t} className="mk-feature">
              <h3>{t}</h3>
              <p>{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mk-section">
        <h2>Up and running in ten minutes</h2>
        <ol className="mk-steps">
          <li><strong>Connect.</strong> Add your marketplace keys, or upload the reports you already download from Seller Central.</li>
          <li><strong>See.</strong> Sales, ad performance, profit and alerts across every marketplace and brand.</li>
          <li><strong>Automate.</strong> Turn on rules that adjust bids, pause waste and grow winners while you sleep.</li>
        </ol>
      </section>

      <section id="pricing" className="mk-section">
        <h2>Simple pricing</h2>
        <PricingTable action={(plan) => <Link className="btn" href={`/signup?plan=${plan}`}>{plan === "free" ? "Start free" : "Start free trial"}</Link>} />
      </section>

      <section className="mk-section">
        <h2>Questions</h2>
        <div className="mk-faq">
          {FAQ.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
    </main>
  );
}

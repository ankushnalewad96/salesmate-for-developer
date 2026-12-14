import Link from "next/link";
import { signOutAction, switchWorkspaceAction } from "@/app/actions/auth";
import { requireContext } from "@/lib/auth/session";
import { listStores } from "@/lib/services/stores";
import { demoOnly } from "@/lib/setup";
import { BRAND } from "@/lib/brand";
import { CommandPalette } from "@/components/CommandPalette";
import { headers } from "next/headers";
import { entitlementsForWorkspace } from "@/lib/services/billing";

const NAV: { group: string; items: [string, string][] }[] = [
  { group: "Insights", items: [["/assistant", "AI assistant"], ["/boards", "Smart Boards"]] },
  {
    group: "Ad report",
    items: [
      ["/", "Overview"],
      ["/campaigns", "Campaigns"],
      ["/advertised-products", "Product report"],
      ["/search-terms", "Search terms"],
      ["/targeting", "Targeting"],
      ["/heatmaps", "Heatmaps"],
      ["/sales-distribution", "Sales distribution"],
    ],
  },
  {
    group: "Retail report",
    items: [
      ["/retail", "Retail overview"],
      ["/product-explorer", "Product explorer"],
      ["/products", "Products & profit"],
      ["/inventory", "Inventory planner"],
      ["/search-query", "Search query (SQP)"],
      ["/search-catalog", "Search catalog (SCP)"],
      ["/alerts", "Alerts"],
    ],
  },
  { group: "Automate", items: [["/automation", "Automation rules"]] },
  { group: "Account", items: [["/stores", "Stores & sync"], ["/clients", "Clients"], ["/settings", "Team & settings"], ["/billing", "Billing"]] },
];

/** Pages that stay reachable when the plan has lapsed. */
const ALWAYS_OPEN = ["/billing", "/settings"];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { db, user, workspace, workspaces } = await requireContext();
  const stores = await listStores(db, workspace.id);
  const ent = await entitlementsForWorkspace(db, workspace.id);
  const path = (await headers()).get("x-pathname") ?? "/";
  const locked = ent.enabled && !ent.active && !ALWAYS_OPEN.some((p) => path === p || path.startsWith(`${p}/`));
  const isGuest = user.email.endsWith("@guest.invalid");
  const sample = stores.filter((s) => s.source === "sample").map((s) => s.name);
  const connected = stores.filter((s) => s.source === "live" || s.source === "env").length;
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          {BRAND}
          <small>{workspace.name}</small>
        </div>
        {workspaces.length > 1 && (
          <form action={switchWorkspaceAction} className="ws-switch">
            <select name="workspaceId" defaultValue={workspace.id} aria-label="Workspace">
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>
            <button className="btn secondary">Switch</button>
          </form>
        )}
        <CommandPalette pages={NAV.flatMap((g) => g.items)} />
        <nav className="nav">
          {NAV.map((g) => (
            <div key={g.group}>
              <div className="nav-group">{g.group}</div>
              {g.items.map(([href, label]) => (
                <Link key={href} href={href} aria-current={path === href || (href !== "/" && path.startsWith(`${href}/`)) ? "page" : undefined}>{label}</Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="me">
          <div className="muted">{user.email}</div>
          <form action={signOutAction}>
            <button className="link-btn">Sign out</button>
          </form>
        </div>
      </aside>
      <main className="main">
        {demoOnly() && (
          <div className="banner">
            Temporary demo: this site has no database yet, so the demo may reset at any time. <Link href="/setup">Site setup</Link>
          </div>
        )}
        {sample.length > 0 && (
          <div className="banner">
            Demo: showing sample data for {sample.join(", ")}. <Link href="/signup">Create an account</Link> to connect your own stores.
          </div>
        )}
        {sample.length === 0 && connected === 0 && (
          <div className="banner">
            No stores connected yet, so there&apos;s no data to show. <Link href="/stores">Connect Amazon, Flipkart or Meesho</Link> to get started.
          </div>
        )}
        {ent.enabled && !isGuest && ent.status === "trialing" && ent.active && (
          <div className="banner">
            Free trial: {ent.daysLeft} day{ent.daysLeft === 1 ? "" : "s"} left. <Link href="/billing">Choose a plan</Link> to keep your data syncing after the trial.
          </div>
        )}
        {ent.enabled && ent.status === "past_due" && ent.active && (
          <div className="banner error">The last payment didn&apos;t go through. <Link href="/billing">Update payment</Link> to avoid interruption.</div>
        )}
        {locked ? (
          <div className="card paywall">
            <h1>{ent.status === "trialing" ? "Your free trial has ended" : "Your plan isn't active"}</h1>
            <p className="sub">Your stores, data and rules are saved. Choose a plan to pick up where you left off.</p>
            <Link className="btn" href="/billing">See plans</Link>
          </div>
        ) : (
          children
        )}
      </main>
    </div>
  );
}

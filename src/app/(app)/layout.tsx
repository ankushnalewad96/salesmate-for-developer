import Link from "next/link";
import { signOutAction, switchWorkspaceAction } from "@/app/actions/auth";
import { requireContext } from "@/lib/auth/session";
import { listStores } from "@/lib/services/stores";
import { demoOnly } from "@/lib/setup";
import { CommandPalette } from "@/components/CommandPalette";
import { SideNav } from "@/components/SideNav";
import { eq } from "drizzle-orm";
import { users } from "@/lib/db/schema";
import { isSuperAdmin } from "@/lib/admin";
import { ROLE_LABEL, staffOnlyPath, type Role } from "@/lib/roles";
import { stopImpersonatingAction } from "@/app/actions/admin";
import { headers } from "next/headers";
import { entitlementsForWorkspace } from "@/lib/services/billing";
import { brandForWorkspace } from "@/lib/services/branding";

const NAV: { group: string; items: [string, string][] }[] = [
  { group: "Insights", items: [["/assistant", "AI assistant"], ["/recommendations", "Recommendations"], ["/boards", "Smart Boards"]] },
  {
    group: "Ad report",
    items: [
      ["/", "Overview"],
      ["/campaigns", "Campaigns"],
      ["/advertised-products", "Product report"],
      ["/search-terms", "Search terms"],
      ["/targeting", "Targeting"],
      ["/pairs", "Good & bad pairs"],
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
  const [ent, brand] = await Promise.all([entitlementsForWorkspace(db, workspace.id), brandForWorkspace(db, workspace.id)]);
  const path = (await headers()).get("x-pathname") ?? "/";
  const locked = ent.enabled && !ent.active && !ALWAYS_OPEN.some((p) => path === p || path.startsWith(`${p}/`));
  const isClient = workspace.role === "client";
  // A brand's client login sees reports only: no stores, team, clients, billing or automation.
  const nav = isClient ? NAV.map((g) => ({ ...g, items: g.items.filter(([href]) => !staffOnlyPath(href)) })).filter((g) => g.items.length) : NAV;
  const impersonating = user.impersonatorId ? await db.select({ email: users.email }).from(users).where(eq(users.id, user.impersonatorId)).then((r) => r[0]?.email ?? "admin") : null;
  const isGuest = user.email.endsWith("@guest.invalid");
  const sample = stores.filter((s) => s.source === "sample").map((s) => s.name);
  const connected = stores.filter((s) => s.source === "live" || s.source === "env").length;
  return (
    <div className="shell" style={brand.color ? ({ "--accent": brand.color } as React.CSSProperties) : undefined}>
      <aside className="sidebar">
        <div className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {brand.logoUrl && <img src={brand.logoUrl} alt="" />}
          {brand.name}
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
        <CommandPalette pages={nav.flatMap((g) => g.items)} />
        <SideNav groups={nav} />
        <div className="me">
          <div className="muted">{user.email}</div>
          <div className="muted">{ROLE_LABEL[workspace.role as Role] ?? workspace.role}</div>
          {isSuperAdmin(user.email) && !impersonating && (
            <Link href="/admin" className="link-btn">Platform admin</Link>
          )}
          <form action={signOutAction}>
            <button className="link-btn">Sign out</button>
          </form>
        </div>
      </aside>
      <main className="main">
        {impersonating && (
          <div className="banner error">
            Support view: you ({impersonating}) are signed in as {user.email}. Changes you make are real.
            <form action={stopImpersonatingAction} style={{ display: "inline", marginLeft: 8 }}>
              <button className="link-btn">Back to platform admin</button>
            </form>
          </div>
        )}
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
            Free trial: {ent.daysLeft} day{ent.daysLeft === 1 ? "" : "s"} left. <Link href="/billing">Choose a plan</Link> to keep your data syncing after the trial, or stay on the Free plan.
          </div>
        )}
        {ent.enabled && ent.status === "past_due" && ent.active && (
          <div className="banner error">The last payment didn&apos;t go through. <Link href="/billing">Update payment</Link> to avoid interruption.</div>
        )}
        {workspace.suspended != null ? (
          <div className="card paywall">
            <h1>This account is suspended</h1>
            <p className="sub">{workspace.suspended || "Access to this account has been paused."} Your data is kept. Contact support to restore access.</p>
          </div>
        ) : locked ? (
          <div className="card paywall">
            <h1>{ent.status === "trialing" ? "Your free trial has ended" : "Your plan isn't active"}</h1>
            <p className="sub">Your stores, data and rules are saved. Choose a paid plan to pick up where you left off, or switch to the Free plan (one marketplace account).</p>
            <Link className="btn" href="/billing">See plans</Link>
          </div>
        ) : (
          children
        )}
      </main>
    </div>
  );
}

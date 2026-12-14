import Link from "next/link";
import { signOutAction, switchWorkspaceAction } from "@/app/actions/auth";
import { requireContext } from "@/lib/auth/session";
import { listStores } from "@/lib/services/stores";
import { demoOnly } from "@/lib/setup";

const NAV = [
  ["/", "Dashboard"],
  ["/campaigns", "Campaigns"],
  ["/search-terms", "Search terms"],
  ["/products", "Products & profit"],
  ["/automation", "Automation rules"],
  ["/alerts", "Alerts"],
  ["/stores", "Stores & sync"],
  ["/settings", "Workspace"],
] as const;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { db, user, workspace, workspaces } = await requireContext();
  const stores = await listStores(db, workspace.id);
  const sample = stores.filter((s) => s.source === "sample").map((s) => s.name);
  const connected = stores.filter((s) => s.source === "live" || s.source === "env").length;
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          Seller Analytics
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
        <nav className="nav">
          {NAV.map(([href, label]) => (
            <Link key={href} href={href}>{label}</Link>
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
        {children}
      </main>
    </div>
  );
}

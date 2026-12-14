import {
  createWorkspaceAction,
  switchWorkspaceAction,
} from "@/app/actions/auth";
import { requireStaff } from "@/lib/auth/session";
import { lastNDays } from "@/lib/dates";
import { inr, pct } from "@/lib/format";
import { computeKpis } from "@/lib/kpi";
import {
  entitlementsForOwner,
  ownerOf,
  usageForOwner,
} from "@/lib/services/billing";
import { atLeast, ROLE_LABEL, type Role } from "@/lib/roles";
import { loadWorkspaceDataset } from "@/lib/services/dataset";
import { listStores } from "@/lib/services/stores";

export const dynamic = "force-dynamic";

/** Agency overview: every seller workspace you can access, with last-30-day headline numbers. */
export default async function Clients() {
  const { db, user, workspace: current, workspaces } = await requireStaff();
  const range = lastNDays(30);
  const rows = await Promise.all(
    workspaces.map(async (w) => {
      const [stores, data] = await Promise.all([
        listStores(db, w.id),
        loadWorkspaceDataset(db, w.id, range),
      ]);
      const k = computeKpis(data);
      const connected = stores.filter((s) => s.source !== "none");
      const failing = stores.filter((s) => s.lastSyncStatus === "error").length;
      const lastSync = connected
        .map((s) => s.lastSyncAt?.getTime() ?? 0)
        .reduce((a, b) => Math.max(a, b), 0);
      return {
        w,
        k,
        connected: connected.map((s) => s.name),
        failing,
        lastSync,
      };
    }),
  );
  const billingOwner = (await ownerOf(db, current.id)) ?? user.id;
  const ent = await entitlementsForOwner(db, billingOwner);
  const usage = await usageForOwner(db, billingOwner);
  const canAdd = atLeast(current.role, "admin");

  return (
    <>
      <h1>Clients</h1>
      <p className="sub">
        Every seller account you manage, last 30 days. Each client&apos;s data,
        stores and rules stay separate.
      </p>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th className="left">Client</th>
              <th className="left">Marketplaces</th>
              <th>Sales</th>
              <th>Ad spend</th>
              <th>ACoS</th>
              <th>TACoS</th>
              <th>Net profit</th>
              <th className="left">Sync</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ w, k, connected, failing, lastSync }) => (
              <tr key={w.id}>
                <td className="left">
                  <strong>{w.name}</strong>
                  <div className="muted">
                    Your role: {ROLE_LABEL[w.role as Role] ?? w.role}
                  </div>
                </td>
                <td className="left">
                  {connected.length ? (
                    connected.join(", ")
                  ) : (
                    <span className="muted">None connected</span>
                  )}
                </td>
                <td>{inr(k.revenue)}</td>
                <td>{inr(k.spend)}</td>
                <td>{pct(k.acos)}</td>
                <td>{pct(k.tacos)}</td>
                <td>{inr(k.netProfit)}</td>
                <td className="left">
                  {failing ? (
                    <span className="status critical">{failing} failing</span>
                  ) : lastSync ? (
                    <span className="status good">Synced</span>
                  ) : (
                    <span className="muted">Never</span>
                  )}
                </td>
                <td>
                  {w.id === current.id ? (
                    <span className="muted">Current</span>
                  ) : (
                    <form action={switchWorkspaceAction}>
                      <input type="hidden" name="workspaceId" value={w.id} />
                      <button className="link-btn">Open</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {canAdd && (
        <div className="card">
          <h2>Add a client</h2>
          <p className="muted">
            A new workspace for another seller or brand.
            {ent.enabled &&
              ` Your plan includes ${ent.plan.workspaces} (${usage.workspaces} used).`}
          </p>
          <form action={createWorkspaceAction} className="inline-form">
            <label>
              Client or brand name
              <input name="name" required placeholder="Client brand" />
            </label>
            <button className="btn">Create client workspace</button>
          </form>
          <p className="muted">
            To give someone access to one client, open that client and add them
            under Team &amp; settings: a Manager to work on it, an Analyst to
            read it, or a Client login so the brand can see its own reports.
          </p>
        </div>
      )}
    </>
  );
}

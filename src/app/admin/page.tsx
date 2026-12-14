import Link from "next/link";
import { getDb } from "@/lib/db";
import { inr, num } from "@/lib/format";
import { listCustomers, platformStats, type CustomerState } from "@/lib/services/admin";

const STATE_LABEL: Record<CustomerState, [string, string]> = {
  trial: ["Trial", "warning"],
  "trial-ended": ["Trial ended", "serious"],
  paying: ["Paying", "good"],
  comped: ["Free (comped)", "good"],
  "past-due": ["Payment failed", "serious"],
  cancelled: ["Cancelled", "critical"],
  expired: ["Expired", "critical"],
  suspended: ["Suspended", "critical"],
  "no-plan": ["No plan", ""],
};

const date = (d: Date | null) => (d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "never");

export default async function AdminHome({ searchParams }: { searchParams: Promise<{ state?: string; q?: string }> }) {
  const { state, q } = await searchParams;
  const db = await getDb();
  const rows = await listCustomers(db);
  const s = platformStats(rows);
  const query = (q ?? "").trim().toLowerCase();
  const shown = rows.filter((r) => (!state || r.state === state) && (!query || r.email.toLowerCase().includes(query) || r.name.toLowerCase().includes(query)));

  return (
    <>
      <h1>Platform overview</h1>
      <p className="sub">Every customer account on this site. A customer is a person who owns at least one workspace (a seller, or an agency with its clients). Demo visitors aren&apos;t counted.</p>
      <div className="tiles">
        <div className="tile"><div className="label">MRR</div><div className="value">{inr(s.mrr)}</div><div className="delta">ARR {inr(s.mrr * 12)}</div></div>
        <div className="tile"><div className="label">Customers</div><div className="value">{num(s.customers)}</div><div className="delta">{s.signups30d} signed up in 30 days</div></div>
        <div className="tile"><div className="label">Paying</div><div className="value">{num(s.paying)}</div><div className="delta">{s.comped} on a free plan you gave</div></div>
        <div className="tile"><div className="label">On trial</div><div className="value">{num(s.trials)}</div><div className="delta">{s.trialsEnded} trials ended without paying</div></div>
        <div className="tile"><div className="label">Trial to paid</div><div className="value">{s.trialConversionPct == null ? "n/a" : `${s.trialConversionPct.toFixed(0)}%`}</div><div className="delta">of finished trials</div></div>
        <div className="tile"><div className="label">Churned (30 days)</div><div className="value">{num(s.churned30d)}</div><div className="delta">{s.pastDue} with a failed payment</div></div>
      </div>

      <div className="grid2">
        <div className="card">
          <h2>Signups and churn by month</h2>
          <table>
            <thead><tr><th className="left">Month</th><th>New customers</th><th>Churned</th></tr></thead>
            <tbody>
              {s.months.map((m) => (
                <tr key={m.month}><td className="left">{m.month}</td><td>{m.signups}</td><td>{m.churned}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h2>Revenue by plan</h2>
          <table>
            <thead><tr><th className="left">Plan</th><th>Customers</th><th>MRR</th></tr></thead>
            <tbody>
              {s.byPlan.map((p) => (
                <tr key={p.plan}><td className="left">{p.plan}</td><td>{p.customers}</td><td>{inr(p.mrr)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h2>Customers</h2>
        <form className="filters" method="get" style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
          <input name="q" defaultValue={q ?? ""} placeholder="Search by email or name" />
          <select name="state" defaultValue={state ?? ""}>
            <option value="">Every status</option>
            {Object.entries(STATE_LABEL).map(([k, [label]]) => (
              <option key={k} value={k}>{label}</option>
            ))}
          </select>
          <button className="btn secondary">Filter</button>
        </form>
        {shown.length === 0 ? (
          <p className="muted">{rows.length ? "No customers match this filter." : "No customers yet. They appear here as soon as someone signs up."}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th className="left">Customer</th>
                <th className="left">Plan</th>
                <th className="left">Status</th>
                <th className="left">Until</th>
                <th>MRR</th>
                <th>Workspaces</th>
                <th>Stores</th>
                <th>People</th>
                <th>AI questions (month)</th>
                <th className="left">Signed up</th>
                <th className="left">Last sign-in</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className="left">
                    <Link href={`/admin/customers/${r.id}`}>{r.email}</Link>
                    {r.name && <div className="muted">{r.name}</div>}
                  </td>
                  <td className="left">{r.plan}</td>
                  <td className="left"><span className={`status ${STATE_LABEL[r.state][1]}`}>{STATE_LABEL[r.state][0]}</span></td>
                  <td className="left">{r.until ? date(r.until) : "n/a"}</td>
                  <td>{inr(r.mrr)}</td>
                  <td>{r.workspaces}</td>
                  <td>{r.stores}</td>
                  <td>{r.seats}</td>
                  <td>{r.aiQuestionsThisMonth}</td>
                  <td className="left">{date(r.signedUpAt)}</td>
                  <td className="left">{date(r.lastLoginAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { endAccessAction, extendTrialAction, impersonateAction, setPlanAction, suspendAction } from "@/app/actions/admin";
import { ActionForm } from "@/components/ActionForm";
import { isSuperAdmin } from "@/lib/admin";
import { PLAN_LIST } from "@/lib/billing/plans";
import { getDb } from "@/lib/db";
import { inr } from "@/lib/format";
import { ROLE_LABEL, type Role } from "@/lib/roles";
import { customerDetail } from "@/lib/services/admin";

const date = (d: Date | null | undefined) => (d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "n/a");

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const c = await customerDetail(db, id);
  if (!c) notFound();
  const sub = c.row?.subscription ?? null;
  const suspended = !!sub?.suspendedAt;

  return (
    <>
      <p className="muted"><Link href="/admin">← All customers</Link></p>
      <h1>{c.user.email}</h1>
      <p className="sub">
        {c.user.name || "No name"} · signed up {date(c.user.createdAt)} · last sign-in {date(c.row?.lastLoginAt)}
      </p>
      {suspended && <div className="banner error">Suspended on {date(sub?.suspendedAt)}{sub?.suspendedReason ? `: ${sub.suspendedReason}` : ""}. The customer and their team can&apos;t use any of these workspaces.</div>}

      <div className="tiles">
        <div className="tile"><div className="label">Plan</div><div className="value">{c.row?.plan ?? "None"}</div><div className="delta">{sub?.provider === "manual" ? "Given free by an admin" : sub?.provider ? `Billed through ${sub.provider}` : "No payment yet"}</div></div>
        <div className="tile"><div className="label">Status</div><div className="value">{sub?.status ?? "none"}</div><div className="delta">until {date(c.row?.until)}</div></div>
        <div className="tile"><div className="label">MRR</div><div className="value">{inr(c.row?.mrr ?? 0)}</div></div>
        <div className="tile"><div className="label">Usage</div><div className="value">{c.row?.workspaces ?? 0} ws</div><div className="delta">{c.row?.stores ?? 0} stores · {c.row?.seats ?? 0} people · {c.row?.aiQuestionsThisMonth ?? 0} AI questions</div></div>
      </div>

      <div className="grid2">
        <div className="card">
          <h2>Workspaces</h2>
          {c.workspaces.map((w) => (
            <div key={w.id} style={{ marginBottom: 16 }}>
              <strong>{w.name}</strong> <span className="muted">created {date(w.createdAt)}</span>
              <div className="muted">
                Stores: {w.stores.filter((s) => s.source !== "none").map((s) => `${s.name} (${s.source}${s.lastSyncStatus === "error" ? ", sync failing" : ""})`).join(", ") || "none connected"}
              </div>
              <table>
                <tbody>
                  {w.people.map((p) => (
                    <tr key={p.userId}>
                      <td className="left">{p.email}</td>
                      <td className="left">{ROLE_LABEL[p.role as Role] ?? p.role}</td>
                      <td>
                        {!isSuperAdmin(p.email) && (
                          <form action={impersonateAction}>
                            <input type="hidden" name="userId" value={p.userId} />
                            <button className="link-btn">View as this person</button>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          {c.recentAi.length > 0 && (
            <>
              <h2>Recent AI questions</h2>
              <ul>
                {c.recentAi.map((q) => (
                  <li key={q.id}>{q.question.slice(0, 120)} <span className="muted">{date(q.createdAt)}</span></li>
                ))}
              </ul>
            </>
          )}
        </div>

        <div>
          <div className="card">
            <h2>Extend the trial</h2>
            <ActionForm action={extendTrialAction} submit="Extend trial">
              <input type="hidden" name="ownerId" value={id} />
              <label>Days to add <input name="days" type="number" min={1} max={365} defaultValue={7} /></label>
            </ActionForm>
          </div>
          <div className="card">
            <h2>Give a plan for free</h2>
            <p className="muted">For partners, pilots or a goodwill credit. Not counted in MRR, and nothing is charged.</p>
            <ActionForm action={setPlanAction} submit="Set plan">
              <input type="hidden" name="ownerId" value={id} />
              <label>Plan <select name="plan" defaultValue="growth">{PLAN_LIST.map((p) => <option key={p.id} value={p.id}>{p.name} ({inr(p.priceInr)}/mo)</option>)}</select></label>
              <label>Months <input name="months" type="number" min={1} max={36} defaultValue={1} /></label>
            </ActionForm>
          </div>
          <div className="card">
            <h2>End access now</h2>
            <p className="muted">Ends a trial or a free plan today. Paid Razorpay subscriptions are cancelled from Razorpay or by the customer.</p>
            <ActionForm action={endAccessAction} submit="End access">
              <input type="hidden" name="ownerId" value={id} />
            </ActionForm>
          </div>
          <div className="card">
            <h2>{suspended ? "Restore the account" : "Suspend the account"}</h2>
            <p className="muted">{suspended ? "They get access back right away." : "Locks every workspace this customer owns, for them and their team. Data is kept."}</p>
            <ActionForm action={suspendAction} submit={suspended ? "Restore" : "Suspend"}>
              <input type="hidden" name="ownerId" value={id} />
              <input type="hidden" name="suspend" value={suspended ? "0" : "1"} />
              {!suspended && <label>Reason shown to them (optional) <input name="reason" maxLength={300} placeholder="e.g. Payment dispute" /></label>}
            </ActionForm>
          </div>
        </div>
      </div>
    </>
  );
}

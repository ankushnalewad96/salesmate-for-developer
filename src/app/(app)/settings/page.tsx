import { eq } from "drizzle-orm";
import { addMemberAction, cancelInviteAction, deleteWorkspaceAction, removeMemberAction, renameWorkspaceAction, setMemberRoleAction } from "@/app/actions/workspace";
import { ASSIGNABLE_ROLES, ROLE_HELP, ROLE_LABEL, type Role } from "@/lib/roles";
import { ActionForm } from "@/components/ActionForm";
import { requireStaff } from "@/lib/auth/session";
import { invites, memberships, users, type Branding } from "@/lib/db/schema";
import { deleteScheduleAction, revokeApiKeyAction, saveBrandingAction, saveScheduleAction, sendScheduleNowAction } from "@/app/actions/developer";
import { ApiKeyForm } from "@/components/ApiKeyForm";
import { listApiKeys } from "@/lib/services/api-keys";
import { entitlementsForWorkspace, ownerOf } from "@/lib/services/billing";
import { brandingOf } from "@/lib/services/branding";
import { emailConfigured, listSchedules, nextSend } from "@/lib/services/email-reports";
import { headers } from "next/headers";
import Link from "next/link";

const when = (d: Date | null) => (d ? d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "never");


export default async function Settings() {
  const { db, user, workspace, workspaces } = await requireStaff();
  const members = await db
    .select({ id: users.id, email: users.email, name: users.name, role: memberships.role })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.workspaceId, workspace.id));
  const pending = await db.select().from(invites).where(eq(invites.workspaceId, workspace.id));
  const isAdmin = workspace.role === "owner" || workspace.role === "admin";
  const isOwner = workspace.role === "owner";
  const label = (r: string) => ROLE_LABEL[r as Role] ?? r;
  const ent = await entitlementsForWorkspace(db, workspace.id);
  const ownsAccount = (await ownerOf(db, workspace.id)) === user.id;
  const [keys, schedules, branding] = await Promise.all([
    isAdmin ? listApiKeys(db, workspace.id) : Promise.resolve([]),
    isAdmin ? listSchedules(db, workspace.id) : Promise.resolve([]),
    ownsAccount ? brandingOf(db, user.id) : Promise.resolve({} as Branding),
  ]);
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host") ?? "your-site"}`;

  return (
    <>
      <h1>Team & settings</h1>
      <p className="sub">
        A workspace holds one seller&apos;s (one client&apos;s) stores, data and rules. Data is never shared between workspaces. People only see the workspaces they&apos;re added to, so
        add a manager to just the clients they work on.
      </p>

      <div className="card">
        <h2>Team</h2>
        <table>
          <thead><tr><th className="left">Email</th><th className="left">Name</th><th className="left">Role</th><th /></tr></thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id}>
                <td className="left">{m.email}</td>
                <td className="left">{m.name}</td>
                <td className="left">
                  {isAdmin && m.role !== "owner" && m.id !== user.id ? (
                    <form action={setMemberRoleAction} className="inline-form">
                      <input type="hidden" name="userId" value={m.id} />
                      <select name="role" defaultValue={m.role} aria-label={`Role for ${m.email}`}>
                        {ASSIGNABLE_ROLES.map((r) => (
                          <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                        ))}
                      </select>
                      <button className="link-btn">Save</button>
                    </form>
                  ) : (
                    label(m.role)
                  )}
                </td>
                <td>
                  {isAdmin && m.role !== "owner" && m.id !== user.id && (
                    <form action={removeMemberAction}>
                      <input type="hidden" name="userId" value={m.id} />
                      <button className="link-btn">Remove</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
            {pending.map((i) => (
              <tr key={i.id}>
                <td className="left">{i.email}</td>
                <td className="left muted">Invited, not signed up yet</td>
                <td className="left">{label(i.role)}</td>
                <td>
                  {isAdmin && (
                    <form action={cancelInviteAction}>
                      <input type="hidden" name="inviteId" value={i.id} />
                      <button className="link-btn">Cancel invite</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {isAdmin && (
          <ActionForm action={addMemberAction} submit="Add to team">
            <div className="form-grid" style={{ marginTop: 12 }}>
              <label>
                Email
                <input name="email" type="email" required />
              </label>
              <label>
                Role
                <select name="role" defaultValue="member">
                  {ASSIGNABLE_ROLES.map((r) => (
                    <option key={r} value={r}>{ROLE_LABEL[r]}: {ROLE_HELP[r]}</option>
                  ))}
                </select>
              </label>
            </div>
            {workspaces.length > 1 && (
              <label className="check">
                <input type="checkbox" name="allClients" /> Also give them this role in every other client you manage (not for client logins)
              </label>
            )}
            <p className="muted">If they don&apos;t have an account yet, they get access as soon as they sign up with this email.</p>
          </ActionForm>
        )}
      </div>

      <div className="card">
        <h2>What each role can do</h2>
        <table>
          <tbody>
            {(["owner", ...ASSIGNABLE_ROLES] as Role[]).map((r) => (
              <tr key={r}>
                <td className="left"><strong>{ROLE_LABEL[r]}</strong></td>
                <td className="left">{ROLE_HELP[r]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>


      {isAdmin && (
        <div className="card" id="api">
          <h2>API keys</h2>
          <p className="muted">
            Pull this workspace&apos;s KPIs, campaigns, search terms, products, good &amp; bad pairs and recommendations into your own tools, or let an AI assistant read them over MCP.
            Send the key as <code>Authorization: Bearer smk_…</code>. Endpoints are listed at <a href="/api/v1" target="_blank" rel="noreferrer">{origin}/api/v1</a>.
          </p>
          {!ent.plan.features.api ? (
            <div className="banner">API access is part of the Growth and Agency plans. <Link href="/billing">Upgrade</Link> to create keys.</div>
          ) : (
            <>
              {keys.length > 0 && (
                <table>
                  <thead><tr><th className="left">Name</th><th className="left">Key</th><th className="left">Access</th><th className="left">Last used</th><th /></tr></thead>
                  <tbody>
                    {keys.map((k) => (
                      <tr key={k.id}>
                        <td className="left">{k.name}</td>
                        <td className="left"><code>{k.prefix}…</code></td>
                        <td className="left">{k.scope === "write" ? "Read & write" : "Read only"}</td>
                        <td className="left">{k.revokedAt ? <span className="status critical">Revoked</span> : when(k.lastUsedAt)}</td>
                        <td>
                          {!k.revokedAt && (
                            <form action={revokeApiKeyAction}>
                              <input type="hidden" name="id" value={k.id} />
                              <button className="link-btn">Revoke</button>
                            </form>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <ApiKeyForm />
              <details>
                <summary>Examples</summary>
                <pre className="code">{`curl -H "Authorization: Bearer smk_…" "${origin}/api/v1/kpis?days=30&mp=amazon"
curl -H "Authorization: Bearer smk_…" "${origin}/api/v1/pairs?verdict=bad&limit=50"
curl -X POST -H "Authorization: Bearer smk_…" -H "content-type: application/json" \\
  -d '{"ruleId":"r-negate"}' "${origin}/api/v1/rules/apply"

MCP (Claude, Cursor and other AI tools): add a remote MCP server
  URL:    ${origin}/api/v1/mcp
  Header: Authorization: Bearer smk_…`}</pre>
              </details>
            </>
          )}
        </div>
      )}

      {isAdmin && (
        <div className="card" id="email-reports">
          <h2>Email reports</h2>
          <p className="muted">A summary of revenue, orders, ad spend, ACoS, TACoS, profit, top campaigns and top recommendations, emailed every week or month. <Link href="/report" target="_blank">Preview or print the report</Link>.</p>
          {!emailConfigured() && <div className="banner">Sending email needs <code>RESEND_API_KEY</code> (free at resend.com) and <code>REPORT_FROM_EMAIL</code> in the server settings. You can still preview and print the report.</div>}
          {!ent.plan.features.emailReports ? (
            <div className="banner">Email reports are part of the paid plans. <Link href="/billing">Upgrade</Link>.</div>
          ) : (
            <>
              {schedules.length > 0 && (
                <table>
                  <thead><tr><th className="left">Every</th><th className="left">To</th><th className="left">Last sent</th><th className="left">Next</th><th /></tr></thead>
                  <tbody>
                    {schedules.map((s) => (
                      <tr key={s.id}>
                        <td className="left">{s.frequency === "weekly" ? "Week" : "Month"}</td>
                        <td className="left">{s.recipients.join(", ")}</td>
                        <td className="left">{when(s.lastSentAt)}{s.lastError && <div className="status critical">{s.lastError}</div>}</td>
                        <td className="left">{nextSend(s)}</td>
                        <td>
                          <div className="inline-form">
                            {emailConfigured() && (
                              <ActionForm action={sendScheduleNowAction} submit="Send now">
                                <input type="hidden" name="id" value={s.id} />
                              </ActionForm>
                            )}
                            <form action={deleteScheduleAction}>
                              <input type="hidden" name="id" value={s.id} />
                              <button className="link-btn">Delete</button>
                            </form>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <ActionForm action={saveScheduleAction} submit="Save schedule">
                <div className="form-grid" style={{ marginTop: 12 }}>
                  <label>
                    Every
                    <select name="frequency" defaultValue="weekly">
                      <option value="weekly">Week (last 7 days)</option>
                      <option value="monthly">Month (last 30 days)</option>
                    </select>
                  </label>
                  <label>
                    Send to
                    <input name="recipients" placeholder="you@brand.com, client@brand.com" required />
                  </label>
                </div>
              </ActionForm>
            </>
          )}
        </div>
      )}

      {ownsAccount && (
        <div className="card" id="branding">
          <h2>White-label branding</h2>
          <p className="muted">Show your agency&apos;s name, logo and colour instead of ours, in the app, on client logins and on emailed reports. Applies to every workspace you own.</p>
          {!ent.plan.features.whiteLabel ? (
            <div className="banner">White-label is part of the Agency plan. <Link href="/billing">Upgrade</Link>.</div>
          ) : (
            <ActionForm action={saveBrandingAction} submit="Save branding">
              <div className="form-grid">
                <label>
                  Name
                  <input name="name" defaultValue={branding.name ?? ""} maxLength={40} placeholder="Your agency" />
                </label>
                <label>
                  Logo link (https)
                  <input name="logoUrl" defaultValue={branding.logoUrl ?? ""} placeholder="https://…/logo.png" />
                </label>
                <label>
                  Accent colour
                  <input name="color" type="color" defaultValue={branding.color || "#1b64be"} />
                </label>
                <label>
                  Support email
                  <input name="supportEmail" type="email" defaultValue={branding.supportEmail ?? ""} placeholder="help@youragency.com" />
                </label>
              </div>
              <label className="check">
                <input type="checkbox" name="useColor" defaultChecked={!!branding.color} /> Use this accent colour
              </label>
            </ActionForm>
          )}
        </div>
      )}

      <div className="card">
        <h2>Workspace name</h2>
        <ActionForm action={renameWorkspaceAction} submit="Rename">
          <input name="name" defaultValue={workspace.name} required />
        </ActionForm>
      </div>
      {isOwner && workspaces.length > 1 && (
        <div className="card">
          <h2>Delete this workspace</h2>
          <p className="muted">Deletes {workspace.name} with all its stores, data, rules, boards and team access. This can&apos;t be undone.</p>
          <ActionForm action={deleteWorkspaceAction} submit="Delete workspace">
            <label>
              Type <strong>{workspace.name}</strong> to confirm
              <input name="confirm" required autoComplete="off" />
            </label>
          </ActionForm>
        </div>
      )}
    </>
  );
}

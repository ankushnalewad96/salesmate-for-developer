import { eq } from "drizzle-orm";
import { addMemberAction, cancelInviteAction, deleteWorkspaceAction, removeMemberAction, renameWorkspaceAction, setMemberRoleAction } from "@/app/actions/workspace";
import { ASSIGNABLE_ROLES, ROLE_HELP, ROLE_LABEL, type Role } from "@/lib/roles";
import { ActionForm } from "@/components/ActionForm";
import { requireStaff } from "@/lib/auth/session";
import { invites, memberships, users } from "@/lib/db/schema";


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

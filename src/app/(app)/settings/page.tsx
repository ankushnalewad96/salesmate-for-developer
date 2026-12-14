import { eq } from "drizzle-orm";
import { addMemberAction, cancelInviteAction, removeMemberAction, renameWorkspaceAction, setMemberRoleAction } from "@/app/actions/workspace";
import { ActionForm } from "@/components/ActionForm";
import { requireContext } from "@/lib/auth/session";
import { invites, memberships, users } from "@/lib/db/schema";

const ROLE_HELP = {
  owner: "Everything, including billing",
  admin: "Connect stores, manage the team and settings",
  member: "Upload reports, sync, edit costs and apply rules",
  viewer: "Read-only",
} as const;

export default async function Settings() {
  const { db, user, workspace } = await requireContext();
  const members = await db
    .select({ id: users.id, email: users.email, name: users.name, role: memberships.role })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.workspaceId, workspace.id));
  const pending = await db.select().from(invites).where(eq(invites.workspaceId, workspace.id));
  const isAdmin = workspace.role === "owner" || workspace.role === "admin";

  return (
    <>
      <h1>Team & settings</h1>
      <p className="sub">A workspace holds one seller&apos;s stores, data and rules. Data is never shared between workspaces.</p>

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
                        <option value="admin">admin</option>
                        <option value="member">member</option>
                        <option value="viewer">viewer</option>
                      </select>
                      <button className="link-btn">Save</button>
                    </form>
                  ) : (
                    m.role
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
                <td className="left">{i.role}</td>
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
                  <option value="admin">Admin: {ROLE_HELP.admin}</option>
                  <option value="member">Member: {ROLE_HELP.member}</option>
                  <option value="viewer">Viewer: {ROLE_HELP.viewer}</option>
                </select>
              </label>
            </div>
            <p className="muted">If they don&apos;t have an account yet, they get access as soon as they sign up with this email.</p>
          </ActionForm>
        )}
      </div>

      <div className="card">
        <h2>Workspace name</h2>
        <ActionForm action={renameWorkspaceAction} submit="Rename">
          <input name="name" defaultValue={workspace.name} required />
        </ActionForm>
      </div>
    </>
  );
}

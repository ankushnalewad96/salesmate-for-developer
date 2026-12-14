import { eq } from "drizzle-orm";
import { createWorkspaceAction } from "@/app/actions/auth";
import { addMemberAction, renameWorkspaceAction } from "@/app/actions/workspace";
import { ActionForm } from "@/components/ActionForm";
import { requireContext } from "@/lib/auth/session";
import { memberships, users } from "@/lib/db/schema";

export default async function Settings() {
  const { db, workspace } = await requireContext();
  const members = await db
    .select({ email: users.email, name: users.name, role: memberships.role })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.workspaceId, workspace.id));

  return (
    <>
      <h1>Workspace</h1>
      <p className="sub">A workspace holds one seller&apos;s stores, data and rules. Data is never shared between workspaces.</p>

      <div className="card">
        <h2>Name</h2>
        <ActionForm action={renameWorkspaceAction} submit="Rename">
          <input name="name" defaultValue={workspace.name} required />
        </ActionForm>
      </div>

      <div className="card">
        <h2>Members</h2>
        <table>
          <thead><tr><th>Email</th><th className="left">Name</th><th className="left">Role</th></tr></thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.email}><td>{m.email}</td><td className="left">{m.name}</td><td className="left">{m.role}</td></tr>
            ))}
          </tbody>
        </table>
        {workspace.role === "owner" && (
          <ActionForm action={addMemberAction} submit="Add member">
            <label style={{ marginTop: 12 }}>
              Add a teammate by email (they need an account first)
              <input name="email" type="email" required />
            </label>
          </ActionForm>
        )}
      </div>

      <div className="card">
        <h2>Another seller?</h2>
        <p className="muted">Agencies and multi-brand sellers can create a separate workspace for each seller and switch between them in the sidebar.</p>
        <form action={createWorkspaceAction} className="inline-form">
          <label>
            Workspace name
            <input name="name" required placeholder="Client brand" />
          </label>
          <button className="btn">Create workspace</button>
        </form>
      </div>
    </>
  );
}

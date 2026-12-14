import { atLeast } from "@/lib/roles";
import Link from "next/link";
import { createBoardAction } from "@/app/actions/boards";
import { requireContext } from "@/lib/auth/session";
import { listBoards, TEMPLATES } from "@/lib/services/boards";

export default async function Boards() {
  const { db, workspace } = await requireContext();
  const canEdit = atLeast(workspace.role, "member");
  const list = await listBoards(db, workspace.id);
  return (
    <>
      <div className="report-head">
        <div>
          <h1>Smart Boards</h1>
          <p className="sub">
            Your own dashboards: pick the numbers, charts and lists you check
            every day and keep them on one page. Every board follows the date
            and marketplace filters.
          </p>
        </div>
      </div>
      {list.length > 0 && (
        <div className="card">
          <h2>Your boards</h2>
          <table>
            <thead>
              <tr>
                <th className="left">Board</th>
                <th>Widgets</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {list.map((b) => (
                <tr key={b.id}>
                  <td className="left">
                    <Link href={`/boards/${b.id}`}>{b.name}</Link>
                  </td>
                  <td>{b.widgets.length}</td>
                  <td>
                    {b.updatedAt.toLocaleDateString("en-IN", {
                      timeZone: "Asia/Kolkata",
                      dateStyle: "medium",
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canEdit && (
        <div className="card">
          <h2>New board</h2>
          <form action={createBoardAction} className="form-grid">
            <label>
              Start from
              <select
                name="template"
                defaultValue={list.length ? "blank" : "ads"}
              >
                {Object.entries(TEMPLATES).map(([id, t]) => (
                  <option key={id} value={id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Name (optional)
              <input
                name="name"
                maxLength={60}
                placeholder="e.g. Diwali campaigns"
              />
            </label>
            <div>
              <button className="btn">Create board</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

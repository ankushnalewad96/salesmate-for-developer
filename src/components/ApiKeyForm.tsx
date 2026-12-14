"use client";

import { useActionState } from "react";
import { createApiKeyAction } from "@/app/actions/developer";

/** Creates an API key and shows the secret once. */
export function ApiKeyForm() {
  const [state, action, pending] = useActionState(createApiKeyAction, undefined);
  return (
    <form action={action}>
      <div className="form-grid" style={{ marginTop: 12 }}>
        <label>
          Name
          <input name="name" placeholder="e.g. Looker Studio, Claude, our ERP" required maxLength={60} />
        </label>
        <label>
          Access
          <select name="scope" defaultValue="read">
            <option value="read">Read only: reports, KPIs, recommendations</option>
            <option value="write">Read & write: can also apply rules on the marketplaces</option>
          </select>
        </label>
      </div>
      <div className="inline-form" style={{ marginTop: 8 }}>
        <button className="btn" disabled={pending}>{pending ? "Creating…" : "Create key"}</button>
        {state?.error && <span className="status critical">{state.error}</span>}
      </div>
      {state?.secret && (
        <div className="banner" style={{ marginTop: 12 }}>
          {state.ok}
          <code className="secret">{state.secret}</code>
          <button type="button" className="link-btn" onClick={() => navigator.clipboard?.writeText(state.secret!)}>Copy</button>
        </div>
      )}
    </form>
  );
}

"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useActionState, useState } from "react";
import { deleteViewAction, saveViewAction } from "@/app/actions/developer";

export interface View {
  id: string;
  name: string;
  path: string;
  query: string;
}

/** Saved filter presets for the current page: one click to re-open, one form to save the current filters. */
export function SavedViews({ views }: { views: View[] }) {
  const path = usePathname();
  const sp = useSearchParams();
  const query = sp.toString();
  const mine = views.filter((v) => v.path === path);
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveViewAction, undefined);
  return (
    <div className="saved-views">
      <span className="muted">Saved views:</span>
      {mine.length === 0 && <span className="muted">none yet</span>}
      {mine.map((v) => (
        <span key={v.id} className={`chip${v.query === query ? " on" : ""}`}>
          <Link href={v.query ? `${v.path}?${v.query}` : v.path}>{v.name}</Link>
          <form action={deleteViewAction} style={{ display: "inline" }}>
            <input type="hidden" name="id" value={v.id} />
            <input type="hidden" name="path" value={path} />
            <button className="chip-x" aria-label={`Delete view ${v.name}`} title="Delete">×</button>
          </form>
        </span>
      ))}
      {open ? (
        <form action={action} className="inline-form">
          <input type="hidden" name="path" value={path} />
          <input type="hidden" name="query" value={query} />
          <input name="name" placeholder="Name these filters" required maxLength={40} autoFocus aria-label="View name" />
          <button className="btn secondary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
          <button type="button" className="link-btn" onClick={() => setOpen(false)}>Cancel</button>
        </form>
      ) : (
        <button type="button" className="link-btn" onClick={() => setOpen(true)}>+ Save current filters</button>
      )}
      {state?.ok && <span className="ok-note">{state.ok}</span>}
      {state?.error && <span className="status critical">{state.error}</span>}
    </div>
  );
}

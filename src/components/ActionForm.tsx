"use client";

import { useActionState } from "react";
import type { ActionState } from "@/app/actions/workspace";

/** A form bound to a server action that shows its success or error message. */
export function ActionForm({
  action,
  children,
  submit,
  className,
  encType,
}: {
  action: (s: ActionState, f: FormData) => Promise<ActionState>;
  children?: React.ReactNode;
  submit: string;
  className?: string;
  encType?: "multipart/form-data";
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className={className} encType={encType}>
      {children}
      <div className="inline-form" style={{ marginTop: 8 }}>
        <button className="btn" disabled={pending}>{pending ? "Working…" : submit}</button>
        {state?.ok && <span className="ok-note">{state.ok}</span>}
        {state?.error && <span className="status critical">{state.error}</span>}
      </div>
    </form>
  );
}

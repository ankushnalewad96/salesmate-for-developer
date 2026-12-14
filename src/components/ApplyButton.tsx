"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

export function ApplyButton({ ruleId, days, mp, count }: { ruleId: string; days: number; mp: string; count: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [, start] = useTransition();

  async function apply() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/rules/apply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ruleId, days, mp }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? res.statusText);
      setMsg(`${body.results.length} actions logged`);
      start(() => router.refresh());
    } catch (e) {
      setMsg(`Failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
      <button className="btn" disabled={busy || count === 0} onClick={apply}>
        {busy ? "Applying…" : `Apply ${count} change${count === 1 ? "" : "s"}`}
      </button>
      {msg && <span className="muted">{msg}</span>}
    </span>
  );
}

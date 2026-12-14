"use client";

import { useRef, useState } from "react";
import { Markdown } from "./Markdown";

interface Turn {
  question: string;
  answer: string;
  pending?: boolean;
}

const SUGGESTIONS = [
  "What should I do this week to grow profit?",
  "Which search terms are wasting ad spend?",
  "Why did sales change compared with the previous period?",
  "Which campaigns should get more budget?",
  "Which products will run out of stock soon?",
  "Where am I losing shoppers in search (SQP)?",
];

export function AssistantChat({ filters, enabled, remaining }: { filters: Record<string, string>; enabled: boolean; remaining: number | null }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(remaining);
  const endRef = useRef<HTMLDivElement>(null);

  async function send(question: string) {
    question = question.trim();
    if (!question || busy) return;
    setBusy(true);
    setQ("");
    const history = turns.filter((t) => !t.pending).map(({ question, answer }) => ({ question, answer }));
    setTurns((t) => [...t, { question, answer: "", pending: true }]);
    const update = (answer: string, pending = true) => setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, answer, pending } : x)));
    try {
      const res = await fetch("/api/ai/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question, filters, history }) });
      if (!res.ok || !res.body) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        update(`⚠ ${err?.error ?? `Request failed (${res.status})`}`, false);
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let text = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        text += dec.decode(value, { stream: true });
        update(text);
        endRef.current?.scrollIntoView({ block: "end" });
      }
      update(text || "No answer.", false);
      setLeft((n) => (n == null ? n : Math.max(0, n - 1)));
    } catch {
      update("⚠ Network error. Try again.", false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat">
      {!turns.length && (
        <div className="suggestions">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" className="chip-btn" disabled={!enabled || busy} onClick={() => send(s)}>{s}</button>
          ))}
        </div>
      )}
      {turns.map((t, i) => (
        <div key={i} className="turn">
          <div className="q">{t.question}</div>
          <div className="a" aria-live="polite">
            {t.answer ? <Markdown text={t.answer} /> : <span className="muted">Reading your data…</span>}
          </div>
        </div>
      ))}
      <div ref={endRef} />
      <form
        className="ask"
        onSubmit={(e) => {
          e.preventDefault();
          void send(q);
        }}
      >
        <textarea
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(q);
            }
          }}
          placeholder={enabled ? "Ask about your sales, ads, products, stock or search performance…" : "The assistant isn't set up yet"}
          rows={2}
          maxLength={2000}
          disabled={!enabled}
          aria-label="Your question"
        />
        <button className="btn" disabled={!enabled || busy || !q.trim()}>{busy ? "Answering…" : "Ask"}</button>
      </form>
      {left != null && Number.isFinite(left) && <p className="muted small">{left} questions left this month.</p>}
    </div>
  );
}

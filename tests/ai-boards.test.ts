import { beforeAll, describe, expect, it } from "vitest";
import { buildSnapshot } from "@/lib/ai/context";
import { getDb, type DB } from "@/lib/db";
import { loadDataset } from "@/lib/data";
import { lastNDays, previousPeriod } from "@/lib/dates";
import { signUp } from "@/lib/services/accounts";
import { addWidget, createBoard, getBoard, listBoards, moveWidget, removeWidget } from "@/lib/services/boards";
import type { Dataset } from "@/lib/types";

describe("AI snapshot", () => {
  let cur: Dataset;
  let prev: Dataset;
  beforeAll(async () => {
    cur = await loadDataset(lastNDays(30));
    prev = await loadDataset(previousPeriod(lastNDays(30)));
  });

  it("summarises the period with capped lists and readable numbers", () => {
    const s = buildSnapshot(cur, prev, null);
    expect(s.currency).toBe("INR");
    expect(s.totals.sales).toBeGreaterThan(0);
    expect(s.previousTotals).not.toBeNull();
    expect(s.campaigns.length).toBeLessThanOrEqual(25);
    expect(s.products.length).toBeLessThanOrEqual(30);
    expect(s.notes.some((n) => n.includes("Search Query Performance"))).toBe(true);
    // percentages are 0-100 with one decimal, not fractions
    if (s.totals.tacosPct != null) expect(s.totals.tacosPct).toBeGreaterThan(1);
    expect(JSON.stringify(s).length).toBeLessThan(120_000);
  });

  it("says what is missing for an empty account", () => {
    const empty: Dataset = { range: cur.range, products: [], sales: [], campaigns: [], keywords: [], ads: [] };
    const s = buildSnapshot(empty, null, null);
    expect(s.notes.join(" ")).toMatch(/No products synced/);
    expect(s.notes.join(" ")).toMatch(/No advertising data/);
  });
});

describe("smart boards", () => {
  let db: DB;
  beforeAll(async () => {
    db = await getDb();
  });

  it("creates from a template, adds, moves and removes widgets, scoped to the workspace", async () => {
    const { workspace } = await signUp(db, { email: "boards@example.com", password: "password123" });
    const other = await signUp(db, { email: "boards2@example.com", password: "password123" });
    const b = await createBoard(db, workspace.id, "", "ads");
    expect(b.name).toBe("Ads performance");
    expect(b.widgets.length).toBe(7);
    const after = await addWidget(db, workspace.id, b.id, { type: "table", metric: "", source: "sqp" });
    expect(after.at(-1)).toMatchObject({ type: "table", source: "sqp" });
    await expect(addWidget(db, workspace.id, b.id, { type: "tile", metric: "nope" })).rejects.toThrow();
    const firstId = after[0].id;
    const moved = await moveWidget(db, workspace.id, b.id, firstId, 1);
    expect(moved[1].id).toBe(firstId);
    const removed = await removeWidget(db, workspace.id, b.id, firstId);
    expect(removed.find((w) => w.id === firstId)).toBeUndefined();
    expect(await getBoard(db, other.workspace.id, b.id)).toBeNull();
    expect(await listBoards(db, other.workspace.id)).toHaveLength(0);
    expect((await listBoards(db, workspace.id)).map((x) => x.id)).toEqual([b.id]);
  });
});

describe("AI assistant", () => {
  it("streams the answer, saves it and counts it against the quota", async () => {
    const { ask, aiQuota, recentQuestions } = await import("@/lib/ai/assistant");
    const db = await getDb();
    const { user, workspace } = await signUp(db, { email: "ai@example.com", password: "password123" });
    const calls: { url: string; body: { model: string; stream: boolean; messages: { role: string; content: string }[] } }[] = [];
    const fake = async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      const lines = [
        ...["Sales ", "rose ", "12%."].map((t) => ({ choices: [{ delta: { content: t }, finish_reason: null }] })),
        { choices: [{ delta: {}, finish_reason: "stop" }] },
        { choices: [], usage: { prompt_tokens: 100, completion_tokens: 5 } },
      ];
      // Split mid-line to check the SSE parser buffers partial chunks.
      const text = lines.map((l) => `data: ${JSON.stringify(l)}\n\n`).join("") + "data: [DONE]\n\n";
      const enc = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(enc.encode(text.slice(0, 37)));
          c.enqueue(enc.encode(text.slice(37)));
          c.close();
        },
      });
      return new Response(body, { status: 200 });
    };
    const snapshot = buildSnapshot({ range: lastNDays(7), products: [], sales: [], campaigns: [], keywords: [], ads: [] }, null, null);
    let out = "";
    for await (const chunk of ask(db, { workspaceId: workspace.id, userId: user.id, question: "How are sales?", snapshot, scope: "test", history: [{ question: "hi", answer: "hello" }] }, fake)) out += chunk;
    expect(out).toBe("Sales rose 12%.");
    expect(calls[0].url).toBe("https://api.groq.com/openai/v1/chat/completions");
    const params = calls[0].body;
    expect(params.stream).toBe(true);
    expect(params.model).toBe("llama-3.3-70b-versatile");
    expect(params.messages.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(params.messages[0].content).toContain('"currency":"INR"');
    const saved = await recentQuestions(db, workspace.id, user.id);
    expect(saved[0]).toMatchObject({ question: "How are sales?", answer: "Sales rose 12%.", inputTokens: 100, outputTokens: 5 });
    expect((await aiQuota(db, workspace.id, user.id)).used).toBe(1);
  });
});

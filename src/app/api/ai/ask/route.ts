import { NextResponse } from "next/server";
import { AiQuotaError, aiEnabled, aiQuota, ask } from "@/lib/ai/assistant";
import { buildSnapshot } from "@/lib/ai/context";
import { LlmError } from "@/lib/ai/llm";
import { apiContext } from "@/lib/auth/session";
import { parseFilters } from "@/lib/filters";
import { sqpView } from "@/lib/services/brand-analytics";
import { loadWorkspaceDataset } from "@/lib/services/dataset";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

interface Body {
  question?: unknown;
  filters?: Record<string, string>;
  history?: { question: string; answer: string }[];
}

/** POST /api/ai/ask { question, filters, history } → the answer as a text stream. */
export async function POST(req: Request) {
  const ctx = await apiContext();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!aiEnabled()) return NextResponse.json({ error: "The AI assistant isn't set up on this server yet (AI_API_KEY is missing)." }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as Body;
  const question = typeof body.question === "string" ? body.question.trim().slice(0, 2000) : "";
  if (!question) return NextResponse.json({ error: "Ask a question" }, { status: 400 });
  const history = Array.isArray(body.history)
    ? body.history.filter((h) => typeof h?.question === "string" && typeof h?.answer === "string").map((h) => ({ question: h.question.slice(0, 2000), answer: h.answer.slice(0, 8000) }))
    : [];

  try {
    const q = await aiQuota(ctx.db, ctx.workspace.id, ctx.user.id);
    if (q.used >= q.limit) throw new AiQuotaError(q.ownerId ? `You've used all ${q.limit} AI questions in your plan this month. Upgrade on the Billing page for more.` : "The demo's AI questions are used up. Create an account to keep going.");
  } catch (e) {
    if (e instanceof AiQuotaError) return NextResponse.json({ error: e.message }, { status: 402 });
    throw e;
  }

  const f = parseFilters(body.filters ?? {});
  const [cur, prev, sqp] = await Promise.all([
    loadWorkspaceDataset(ctx.db, ctx.workspace.id, f.range, f.marketplaces),
    loadWorkspaceDataset(ctx.db, ctx.workspace.id, f.compare, f.marketplaces),
    sqpView(ctx.db, ctx.workspace.id),
  ]);
  const snapshot = buildSnapshot(cur, prev, sqp.period ? { period: `${sqp.period.from} to ${sqp.period.to}`, rows: sqp.rows, prevRows: sqp.prevRows } : null);
  const gen = ask(ctx.db, { workspaceId: ctx.workspace.id, userId: ctx.user.id, question, snapshot, history, scope: `${f.range.from}..${f.range.to} ${f.marketplaces.join(",")}` });
  const enc = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await gen.next();
        if (done) controller.close();
        else controller.enqueue(enc.encode(value));
      } catch (e) {
        const msg =
          e instanceof AiQuotaError
            ? e.message
            : e instanceof LlmError && e.status === 429
              ? "The assistant is busy right now (the AI provider's rate limit). Try again in a minute."
              : e instanceof LlmError && (e.status === 401 || e.status === 403)
                ? "The AI key on this server is invalid. Ask the admin to check AI_API_KEY."
                : e instanceof LlmError
                  ? `The AI service returned an error${e.status ? ` (${e.status})` : ""}: ${e.message}`
                  : "Something went wrong while answering. Try again.";
        if (!(e instanceof AiQuotaError)) console.error("ai/ask", e);
        controller.enqueue(enc.encode(`\n\n⚠ ${msg}`));
        controller.close();
      }
    },
    cancel() {
      void gen.return(undefined);
    },
  });
  return new Response(stream, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
}

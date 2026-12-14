import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { and, count, desc, eq, gte } from "drizzle-orm";
import type { DB } from "../db";
import { aiMessages, users } from "../db/schema";
import { entitlementsForOwner, ownerOf } from "../services/billing";
import type { AiSnapshot } from "./context";

export const AI_MODEL = process.env.AI_MODEL || "claude-opus-5-5";
export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;
/** Demo (guest) visitors share the owner's API key, so they get only a few questions. */
const GUEST_LIMIT = 5;

const SYSTEM = `You are the analytics assistant inside a seller analytics app for Indian marketplace sellers (Amazon.in, Flipkart, Meesho).
You answer questions about the seller's own sales, advertising, products, inventory and search performance.

How to answer:
- Use only the data snapshot provided. Quote the actual numbers (₹ with Indian digit grouping, percentages to one decimal). If the snapshot doesn't contain what is needed, say what is missing and which report or connection would provide it.
- Compare with the previous period when it helps, and say whether a change is good or bad.
- When the seller asks what to do, give specific actions tied to named campaigns, search terms or SKUs (for example: lower the bid on X, add Y as a negative exact keyword, raise the budget of Z, reorder N units of SKU). Explain the reason with the numbers in one line each.
- ACoS = ad spend / ad sales. TACoS = ad spend / total sales. ROAS = ad sales / ad spend. Lower ACoS and TACoS are better.
- Keep answers short and skimmable: a one-line answer first, then at most a few bullets or a small table. Use Markdown. No preamble.
- Don't invent campaigns, products or numbers. Don't give tax, legal or investment advice.`;

export class AiQuotaError extends Error {}

const monthStart = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
};

/** Questions left this month for the account that owns the workspace (null = unlimited). */
export async function aiQuota(db: DB, workspaceId: string, userId: string) {
  const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
  if (u?.email.endsWith("@guest.invalid")) {
    const [{ n }] = await db.select({ n: count() }).from(aiMessages).where(eq(aiMessages.userId, userId));
    return { limit: GUEST_LIMIT, used: Number(n), ownerId: null as string | null };
  }
  const ownerId = await ownerOf(db, workspaceId);
  const ent = await entitlementsForOwner(db, ownerId);
  const [{ n }] = ownerId
    ? await db.select({ n: count() }).from(aiMessages).where(and(eq(aiMessages.ownerId, ownerId), gte(aiMessages.createdAt, monthStart())))
    : [{ n: 0 }];
  if (ent.enabled && !ent.active) throw new AiQuotaError("Your plan isn't active. Choose a plan on the Billing page to use the assistant.");
  return { limit: ent.plan.aiQuestions, used: Number(n), ownerId };
}

export async function recentQuestions(db: DB, workspaceId: string, userId: string, limit = 20) {
  return db
    .select()
    .from(aiMessages)
    .where(and(eq(aiMessages.workspaceId, workspaceId), eq(aiMessages.userId, userId)))
    .orderBy(desc(aiMessages.createdAt))
    .limit(limit);
}

export interface AskInput {
  workspaceId: string;
  userId: string;
  question: string;
  snapshot: AiSnapshot;
  scope: string;
  /** Earlier turns of this conversation, oldest first */
  history: { question: string; answer: string }[];
}

/**
 * Streams the answer as plain text chunks. Saves the question and answer when done.
 * The data snapshot goes in the system prompt (cached), so follow-up questions on
 * the same period reuse it.
 */
export async function* ask(db: DB, input: AskInput, client = new Anthropic()): AsyncGenerator<string> {
  const quota = await aiQuota(db, input.workspaceId, input.userId);
  if (quota.used >= quota.limit) {
    throw new AiQuotaError(
      quota.ownerId ? `You've used all ${quota.limit} AI questions in your plan this month. Upgrade on the Billing page for more.` : `The demo includes ${GUEST_LIMIT} AI questions. Create an account to keep going.`,
    );
  }
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const h of input.history.slice(-4)) messages.push({ role: "user", content: h.question }, { role: "assistant", content: h.answer || "(no answer)" });
  messages.push({ role: "user", content: input.question });

  const stream = client.beta.messages.stream({
    model: AI_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium" },
    system: [
      { type: "text", text: SYSTEM },
      { type: "text", text: `Data snapshot (JSON):\n${JSON.stringify(input.snapshot)}`, cache_control: { type: "ephemeral" } },
    ],
    messages,
  });

  let answer = "";
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
      answer += event.delta.text;
      yield event.delta.text;
    }
  }
  const final = await stream.finalMessage();
  if (final.stop_reason === "refusal") {
    const note = "\n\nI can't help with that request. Try asking about your sales, ads, products or stock.";
    answer += note;
    yield note;
  } else if (final.stop_reason === "max_tokens") {
    const note = "\n\n(The answer was cut short. Ask a narrower question.)";
    answer += note;
    yield note;
  }
  await db.insert(aiMessages).values({
    workspaceId: input.workspaceId,
    userId: input.userId,
    ownerId: quota.ownerId,
    question: input.question,
    answer,
    scope: input.scope,
    inputTokens: (final.usage.input_tokens ?? 0) + (final.usage.cache_read_input_tokens ?? 0) + (final.usage.cache_creation_input_tokens ?? 0),
    outputTokens: final.usage.output_tokens ?? 0,
  });
}

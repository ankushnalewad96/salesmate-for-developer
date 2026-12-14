/**
 * Minimal streaming client for any OpenAI-compatible chat API, so the assistant can run on
 * open-source models: Groq (default, free tier), OpenRouter, Together, or a self-hosted
 * Ollama / vLLM server. Configure with AI_BASE_URL, AI_API_KEY and AI_MODEL.
 */

export const AI_BASE_URL = (process.env.AI_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/+$/, "");
export const AI_MODEL = process.env.AI_MODEL || "llama-3.3-70b-versatile";
const apiKey = () => process.env.AI_API_KEY || process.env.GROQ_API_KEY || "";
const isLocal = () => /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|host\.docker\.internal|\[::1\])(:|\/|$)/.test(AI_BASE_URL);

/** A key is needed unless the server is self-hosted on this machine (Ollama needs none). */
export const llmConfigured = () => !!apiKey() || isLocal() || !!process.env.AI_BASE_URL;

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
}

export interface ChatResult {
  finishReason: string | null;
  inputTokens: number;
  outputTokens: number;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** Streams text deltas; the generator's return value carries the finish reason and token usage. */
export async function* streamChat(req: ChatRequest, fetchImpl: FetchLike = fetch): AsyncGenerator<string, ChatResult> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (apiKey()) headers.authorization = `Bearer ${apiKey()}`;
  // OpenRouter uses these to show the app on its dashboard; other providers ignore them.
  headers["x-title"] = "Seller Analytics";

  const res = await fetchImpl(`${AI_BASE_URL}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: AI_MODEL,
      messages: req.messages,
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: req.maxTokens ?? 2000,
      temperature: req.temperature ?? 0.3,
    }),
  }).catch((e: unknown) => {
    throw new LlmError(`Could not reach the AI server (${e instanceof Error ? e.message : String(e)})`, null);
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    let detail = text.slice(0, 300);
    try {
      detail = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? detail;
    } catch {
      /* not JSON */
    }
    throw new LlmError(detail || `HTTP ${res.status}`, res.status);
  }

  const result: ChatResult = { finishReason: null, inputTokens: 0, outputTokens: 0 };
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") return result;
        let chunk: {
          choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
          x_groq?: { usage?: { prompt_tokens?: number; completion_tokens?: number } };
          error?: { message?: string };
        };
        try {
          chunk = JSON.parse(data);
        } catch {
          continue;
        }
        if (chunk.error) throw new LlmError(chunk.error.message ?? "The AI server returned an error", null);
        const usage = chunk.usage ?? chunk.x_groq?.usage;
        if (usage) {
          result.inputTokens = usage.prompt_tokens ?? result.inputTokens;
          result.outputTokens = usage.completion_tokens ?? result.outputTokens;
        }
        const choice = chunk.choices?.[0];
        if (choice?.finish_reason) result.finishReason = choice.finish_reason;
        const text = choice?.delta?.content;
        if (text) yield text;
      }
    }
  } finally {
    reader.releaseLock();
  }
  return result;
}

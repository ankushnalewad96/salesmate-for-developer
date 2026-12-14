/**
 * Small fetch wrapper used by every marketplace client: JSON in/out, retries
 * on throttling (429) and server errors with exponential backoff, honouring
 * Retry-After. `fetchImpl` is injectable so the clients can be unit tested.
 */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface HttpOptions {
  fetchImpl?: FetchLike;
  maxRetries?: number;
  /** Base backoff in ms; doubled per attempt */
  backoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public body: string,
    url: string,
  ) {
    super(`HTTP ${status} from ${url.split("?")[0]}: ${body.slice(0, 300)}`);
  }
}

export const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function request(url: string, init: RequestInit = {}, opts: HttpOptions = {}): Promise<Response> {
  const f = opts.fetchImpl ?? fetch;
  const max = opts.maxRetries ?? 5;
  const base = opts.backoffMs ?? 1000;
  const sleep = opts.sleep ?? defaultSleep;
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await f(url, init);
    } catch (e) {
      // DNS failures, resets, timeouts: retry twice, then report the underlying cause.
      if (attempt >= Math.min(max, 2)) {
        const cause = (e as { cause?: { code?: string; message?: string } }).cause;
        throw new Error(`Network error calling ${new URL(url).host}: ${cause?.code ?? cause?.message ?? (e as Error).message}`);
      }
      await sleep(base * 2 ** attempt);
      continue;
    }
    if (res.ok) return res;
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= max) throw new HttpError(res.status, await res.text().catch(() => ""), url);
    const retryAfter = Number(res.headers.get("retry-after"));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : base * 2 ** attempt);
  }
}

export async function requestJson<T>(url: string, init: RequestInit = {}, opts: HttpOptions = {}): Promise<T> {
  const res = await request(url, init, opts);
  const text = await res.text();
  return (text ? JSON.parse(text) : {}) as T;
}

/** Downloads a report document, transparently gunzipping it. */
export async function downloadText(url: string, gzip: boolean, opts: HttpOptions = {}): Promise<string> {
  const res = await request(url, {}, opts);
  const buf = new Uint8Array(await res.arrayBuffer());
  const isGz = gzip || (buf[0] === 0x1f && buf[1] === 0x8b);
  if (!isGz) return new TextDecoder("utf-8").decode(buf);
  const { gunzipSync } = await import("node:zlib");
  return gunzipSync(buf).toString("utf-8");
}

/** Polls `check` until it returns a value, with a growing delay, up to `timeoutMs`. */
export async function poll<T>(check: () => Promise<T | null>, { intervalMs = 5000, timeoutMs = 15 * 60_000, sleep = defaultSleep } = {}): Promise<T> {
  const start = Date.now();
  let wait = intervalMs;
  for (;;) {
    const v = await check();
    if (v != null) return v;
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s waiting for report`);
    await sleep(wait);
    wait = Math.min(wait * 1.5, 60_000);
  }
}

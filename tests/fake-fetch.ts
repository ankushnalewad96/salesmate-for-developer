import { gzipSync } from "node:zlib";
import type { FetchLike } from "@/lib/connectors/http";

export type Handler = (url: URL, init: RequestInit & { json?: any }) => Response | Promise<Response> | unknown;
export interface Call {
  method: string;
  url: URL;
  body: any;
  headers: Record<string, string>;
}

export const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
export const gz = (text: string) => new Response(gzipSync(Buffer.from(text)));

/** Routes "METHOD host/path" (regex) to handlers; records every call. */
export function fakeFetch(routes: [string, Handler][]): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (input, init = {}) => {
    const url = new URL(input);
    const method = (init.method ?? "GET").toUpperCase();
    let body: any = init.body;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        /* form body */
      }
    } else if (body instanceof URLSearchParams) body = Object.fromEntries(body);
    const headers = Object.fromEntries(Object.entries((init.headers as Record<string, string>) ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    calls.push({ method, url, body, headers });
    const key = `${method} ${url.host}${url.pathname}`;
    const route = routes.find(([re]) => new RegExp(`^${re}$`).test(key));
    if (!route) return new Response(`no route for ${key}`, { status: 404 });
    const out = await route[1](url, { ...init, json: body });
    return out instanceof Response ? out : json(out);
  };
  return { fetch, calls };
}

export const noSleep = async () => {};

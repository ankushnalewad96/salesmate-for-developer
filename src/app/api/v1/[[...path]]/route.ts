import { NextResponse, type NextRequest } from "next/server";
import { OPERATIONS, operationByName, operationByPath, type Params } from "@/lib/api/v1";
import { getDb } from "@/lib/db";
import { ApiAuthError, authenticateApiKey } from "@/lib/services/api-keys";

export const dynamic = "force-dynamic";

const VERSION = "1.0.0";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, OPTIONS" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: CORS });

// A small per-key limit so one script can't starve everyone else (per server instance).
const hits = new Map<string, { n: number; reset: number }>();
function limited(keyId: string, perMinute = 120) {
  const now = Date.now();
  const h = hits.get(keyId);
  if (!h || h.reset < now) {
    hits.set(keyId, { n: 1, reset: now + 60_000 });
    return false;
  }
  return ++h.n > perMinute;
}

async function readBody(req: NextRequest): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" ? v : {};
  } catch {
    throw new ApiAuthError("The request body isn't valid JSON", 400);
  }
}

const asParams = (o: Record<string, unknown>): Params =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v.join(",") : v == null ? undefined : String(v)]));

function index() {
  return json({
    name: "Seller analytics API",
    version: VERSION,
    auth: "Authorization: Bearer <key>. Create keys in Settings → API keys (owner or admin).",
    mcp: "POST /api/v1/mcp (JSON-RPC 2.0, MCP streamable HTTP). Tools mirror the endpoints below.",
    endpoints: OPERATIONS.map((o) => ({ method: o.method, path: `/api/v1${o.path}`, scope: o.scope, description: o.description, params: o.params })),
  });
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

async function handle(req: NextRequest, path: string[]) {
  const route = `/${path.join("/")}`;
  if (route === "/" && req.method === "GET") return index();
  if (route === "/mcp") return mcp(req);
  const op = operationByPath(req.method, route);
  if (!op) return json({ error: `No endpoint ${req.method} /api/v1${route}. GET /api/v1 lists them.` }, 404);
  const db = await getDb();
  try {
    const { key, workspace } = await authenticateApiKey(db, req.headers.get("authorization"), op.scope);
    if (limited(key.id)) return json({ error: "Too many requests: 120 a minute per key" }, 429);
    const params = { ...Object.fromEntries(req.nextUrl.searchParams), ...(req.method === "POST" ? asParams(await readBody(req)) : {}) };
    const data = await op.run({ db, workspaceId: workspace.id }, params);
    return json({ workspace, ...(data as object) });
  } catch (e) {
    if (e instanceof ApiAuthError) return json({ error: e.message }, e.status);
    return json({ error: (e as Error).message }, 400);
  }
}

// ---------- MCP (Model Context Protocol) over streamable HTTP, JSON responses ----------

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };
const rpcResult = (id: Rpc["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const rpcError = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function mcp(req: NextRequest) {
  if (req.method !== "POST") return json({ error: "Send MCP JSON-RPC messages with POST" }, 405);
  const db = await getDb();
  let auth;
  try {
    auth = await authenticateApiKey(db, req.headers.get("authorization"), "read");
  } catch (e) {
    const err = e as ApiAuthError;
    return json(rpcError(null, -32001, err.message), err.status ?? 401);
  }
  if (limited(auth.key.id)) return json(rpcError(null, -32002, "Too many requests: 120 a minute per key"), 429);
  let body: unknown;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return json(rpcError(null, -32700, "Parse error"), 400);
  }
  const batch = Array.isArray(body) ? (body as Rpc[]) : [body as Rpc];
  const out = [];
  for (const msg of batch) {
    const r = await mcpOne(msg, { db, workspaceId: auth.workspace.id }, auth.key.scope);
    if (r) out.push(r);
  }
  if (!out.length) return new NextResponse(null, { status: 202, headers: CORS });
  return json(Array.isArray(body) ? out : out[0]);
}

async function mcpOne(msg: Rpc, ctx: { db: Awaited<ReturnType<typeof getDb>>; workspaceId: string }, scope: "read" | "write") {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return rpcError(msg?.id, -32600, "Invalid request");
  // Notifications (no id) get no response.
  if (msg.id === undefined) return null;
  switch (msg.method) {
    case "initialize":
      return rpcResult(msg.id, {
        protocolVersion: typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion : "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "seller-analytics", version: VERSION },
        instructions: "Marketplace sales and advertising analytics for one seller workspace (Amazon, Flipkart, Meesho). Amounts are in Indian rupees.",
      });
    case "ping":
      return rpcResult(msg.id, {});
    case "tools/list":
      return rpcResult(msg.id, {
        tools: OPERATIONS.filter((o) => o.scope === "read" || scope === "write").map((o) => ({
          name: o.name,
          description: o.description,
          inputSchema: { type: "object", properties: Object.fromEntries(Object.entries(o.params).map(([k, d]) => [k, { type: "string", description: d }])), ...(o.name === "apply_rule" ? { required: ["ruleId"] } : {}) },
          annotations: { readOnlyHint: o.scope === "read" },
        })),
      });
    case "tools/call": {
      const op = operationByName(String(msg.params?.name ?? ""));
      if (!op) return rpcError(msg.id, -32602, `Unknown tool ${String(msg.params?.name)}`);
      if (op.scope === "write" && scope !== "write") return rpcResult(msg.id, { isError: true, content: [{ type: "text", text: "This key is read-only. Create a read & write key to apply rules." }] });
      try {
        const data = await op.run(ctx, asParams((msg.params?.arguments as Record<string, unknown>) ?? {}));
        return rpcResult(msg.id, { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data });
      } catch (e) {
        return rpcResult(msg.id, { isError: true, content: [{ type: "text", text: (e as Error).message }] });
      }
    }
    default:
      return rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

type Ctx = { params: Promise<{ path?: string[] }> };
export async function GET(req: NextRequest, { params }: Ctx) {
  return handle(req, (await params).path ?? []);
}
export async function POST(req: NextRequest, { params }: Ctx) {
  return handle(req, (await params).path ?? []);
}

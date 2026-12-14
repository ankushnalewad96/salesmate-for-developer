import { and, asc, eq } from "drizzle-orm";
import type { DB } from "../db";
import { boards, type BoardWidget } from "../db/schema";
import { METRICS } from "../reports";
import { RETAIL_METRICS } from "../retail";

/** Every metric a widget can show. All are fields of Kpis, so one computeKpis() serves them all. */
export const BOARD_METRICS = { ...RETAIL_METRICS, ...METRICS } as const;
export type BoardMetric = keyof typeof BOARD_METRICS;
export const isBoardMetric = (v: unknown): v is BoardMetric => typeof v === "string" && v in BOARD_METRICS;

export const TABLE_SOURCES = {
  campaigns: "Top campaigns by spend",
  "search-terms": "Top search terms by spend",
  "wasted-terms": "Search terms wasting spend",
  products: "Top products by sales",
  inventory: "Stock risks",
  sqp: "Search query opportunities (SQP)",
} as const;
export type TableSource = keyof typeof TABLE_SOURCES;
export const isTableSource = (v: unknown): v is TableSource => typeof v === "string" && v in TABLE_SOURCES;

const id = () => Math.random().toString(36).slice(2, 10);
const w = (type: BoardWidget["type"], metric: string, source?: TableSource): BoardWidget => ({ id: id(), type, metric, ...(source ? { source } : {}) });

export const TEMPLATES = {
  blank: { name: "Blank board", widgets: () => [] as BoardWidget[] },
  ads: {
    name: "Ads performance",
    widgets: () => [w("tile", "spend"), w("tile", "adSales"), w("tile", "acos"), w("tile", "roas"), w("trend", "acos"), w("table", "spend", "campaigns"), w("table", "spend", "wasted-terms")],
  },
  retail: {
    name: "Retail health",
    widgets: () => [w("tile", "revenue"), w("tile", "units"), w("tile", "sessionCvr"), w("tile", "tacos"), w("trend", "revenue"), w("table", "revenue", "products"), w("table", "revenue", "inventory")],
  },
  owner: {
    name: "Owner's weekly view",
    widgets: () => [w("tile", "revenue"), w("tile", "netProfit"), w("tile", "tacos"), w("tile", "organicSales"), w("trend", "netProfit"), w("table", "revenue", "products"), w("table", "revenue", "sqp")],
  },
} as const;
export type TemplateId = keyof typeof TEMPLATES;
export const isTemplate = (v: unknown): v is TemplateId => typeof v === "string" && v in TEMPLATES;

const MAX_WIDGETS = 24;
const clean = (s: string) => s.trim().replace(/\s+/g, " ").slice(0, 60);

export const listBoards = (db: DB, workspaceId: string) => db.select().from(boards).where(eq(boards.workspaceId, workspaceId)).orderBy(asc(boards.createdAt));

export async function getBoard(db: DB, workspaceId: string, boardId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(boardId)) return null;
  const [b] = await db.select().from(boards).where(and(eq(boards.id, boardId), eq(boards.workspaceId, workspaceId)));
  return b ?? null;
}

export async function createBoard(db: DB, workspaceId: string, name: string, template: TemplateId = "blank") {
  const [b] = await db
    .insert(boards)
    .values({ workspaceId, name: clean(name) || TEMPLATES[template].name, widgets: TEMPLATES[template].widgets() })
    .returning();
  return b;
}

async function mutate(db: DB, workspaceId: string, boardId: string, f: (widgets: BoardWidget[]) => BoardWidget[]) {
  const b = await getBoard(db, workspaceId, boardId);
  if (!b) throw new Error("Board not found");
  const widgets = f(b.widgets);
  await db.update(boards).set({ widgets, updatedAt: new Date() }).where(eq(boards.id, b.id));
  return widgets;
}

export async function addWidget(db: DB, workspaceId: string, boardId: string, input: { type: string; metric: string; source?: string }) {
  if (!["tile", "trend", "table"].includes(input.type)) throw new Error("Pick a widget type");
  if (input.type === "table" ? !isTableSource(input.source) : !isBoardMetric(input.metric)) throw new Error("Pick what the widget shows");
  return mutate(db, workspaceId, boardId, (ws) => {
    if (ws.length >= MAX_WIDGETS) throw new Error(`A board holds up to ${MAX_WIDGETS} widgets`);
    return [...ws, w(input.type as BoardWidget["type"], input.type === "table" ? "revenue" : input.metric, input.type === "table" ? (input.source as TableSource) : undefined)];
  });
}

export const removeWidget = (db: DB, workspaceId: string, boardId: string, widgetId: string) => mutate(db, workspaceId, boardId, (ws) => ws.filter((x) => x.id !== widgetId));

export const moveWidget = (db: DB, workspaceId: string, boardId: string, widgetId: string, dir: -1 | 1) =>
  mutate(db, workspaceId, boardId, (ws) => {
    const i = ws.findIndex((x) => x.id === widgetId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ws.length) return ws;
    const next = ws.slice();
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });

export async function renameBoard(db: DB, workspaceId: string, boardId: string, name: string) {
  if (!clean(name)) throw new Error("Enter a name");
  await db.update(boards).set({ name: clean(name), updatedAt: new Date() }).where(and(eq(boards.id, boardId), eq(boards.workspaceId, workspaceId)));
}

export async function deleteBoard(db: DB, workspaceId: string, boardId: string) {
  await db.delete(boards).where(and(eq(boards.id, boardId), eq(boards.workspaceId, workspaceId)));
}

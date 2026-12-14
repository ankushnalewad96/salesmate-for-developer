import { and, desc, eq, inArray } from "drizzle-orm";
import { parseScp, parseSqp, type ScpRow, type SqpRow } from "../connectors/amazon/brand-analytics";
import type { DB } from "../db";
import { reportFiles, stores } from "../db/schema";

export interface BaPeriod {
  /** from_to, used in the URL */
  id: string;
  from: string;
  to: string;
  scope: string;
}

interface BaFile extends BaPeriod {
  content: string;
}

/** Uploaded Brand Analytics files of one kind for the workspace's Amazon stores, newest upload first per period+scope. */
async function files(db: DB, workspaceId: string, kind: "amazon_sqp" | "amazon_scp"): Promise<BaFile[]> {
  const ids = (await db.select({ id: stores.id }).from(stores).where(and(eq(stores.workspaceId, workspaceId), eq(stores.marketplace, "amazon")))).map((s) => s.id);
  if (!ids.length) return [];
  const rows = await db
    .select()
    .from(reportFiles)
    .where(and(inArray(reportFiles.storeId, ids), eq(reportFiles.kind, kind)))
    .orderBy(desc(reportFiles.uploadedAt));
  const seen = new Set<string>();
  const out: BaFile[] = [];
  for (const r of rows) {
    if (!r.meta.from || !r.meta.to) continue;
    const scope = r.meta.scope ?? "";
    const key = `${r.meta.from}_${r.meta.to}|${scope}`;
    if (seen.has(key)) continue; // a re-upload of the same week replaces the older file
    seen.add(key);
    out.push({ id: `${r.meta.from}_${r.meta.to}`, from: r.meta.from, to: r.meta.to, scope, content: r.content });
  }
  return out.sort((a, b) => b.to.localeCompare(a.to) || a.scope.localeCompare(b.scope));
}

export interface BaView<R> {
  periods: BaPeriod[];
  scopes: string[];
  period: BaPeriod | null;
  scope: string;
  /** The uploaded period of the same length just before the selected one */
  previous: BaPeriod | null;
  rows: R[];
  prevRows: R[] | null;
}

const len = (p: { from: string; to: string }) => Date.parse(p.to) - Date.parse(p.from);

async function view<R>(db: DB, workspaceId: string, kind: "amazon_sqp" | "amazon_scp", parse: (c: string) => R[], periodId?: string, scopeParam?: string): Promise<BaView<R>> {
  const all = await files(db, workspaceId, kind);
  const scopes = Array.from(new Set(all.map((f) => f.scope)));
  const scope = scopeParam && scopes.includes(scopeParam) ? scopeParam : (scopes[0] ?? "");
  const inScope = all.filter((f) => f.scope === scope);
  const periods = inScope.map(({ content: _c, ...p }) => p);
  const cur = inScope.find((f) => f.id === periodId) ?? inScope[0] ?? null;
  const prev = cur ? (inScope.find((f) => f.to < cur.from && len(f) === len(cur)) ?? null) : null;
  const strip = (f: BaFile | null): BaPeriod | null => (f ? { id: f.id, from: f.from, to: f.to, scope: f.scope } : null);
  return { periods, scopes, scope, period: strip(cur), previous: strip(prev), rows: cur ? parse(cur.content) : [], prevRows: prev ? parse(prev.content) : null };
}

export const sqpView = (db: DB, workspaceId: string, period?: string, scope?: string) => view<SqpRow>(db, workspaceId, "amazon_sqp", parseSqp, period, scope);
export const scpView = (db: DB, workspaceId: string, period?: string, scope?: string) => view<ScpRow>(db, workspaceId, "amazon_scp", parseScp, period, scope);

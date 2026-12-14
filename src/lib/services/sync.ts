import { and, asc, between, eq, inArray, isNull, lt, ne, or } from "drizzle-orm";
import { lastNDays } from "../dates";
import type { DB } from "../db";
import { adDaily, campaigns, keywords, products, salesDaily, stores, syncRuns } from "../db/schema";
import type { AdDaily, DateRange, SalesDaily } from "../types";
import { connectorForStore, type Store } from "./stores";

const FIRST_SYNC_DAYS = 90;
/** Re-pull recent days on every sync: orders change status and ad attribution lands up to 7 days late. */
const INCREMENTAL_DAYS = 35;

async function insertBatched<T>(rows: T[], insert: (batch: T[]) => Promise<unknown>, size = 500) {
  for (let i = 0; i < rows.length; i += size) await insert(rows.slice(i, i + size));
}

function aggregate<T, K extends keyof T>(rows: T[], keyOf: (r: T) => string, sumKeys: K[]): T[] {
  const by = new Map<string, T>();
  for (const r of rows) {
    const k = keyOf(r);
    const cur = by.get(k);
    if (!cur) by.set(k, { ...r });
    else for (const s of sumKeys) (cur[s] as number) += r[s] as number;
  }
  return Array.from(by.values());
}

export interface SyncResult {
  storeId: string;
  status: "ok" | "error";
  counts?: Record<string, number>;
  error?: string;
}

/** Pulls data for one store from its marketplace and replaces the stored copy for the range. */
export async function syncStore(db: DB, store: Store, opts: { range?: DateRange } = {}): Promise<SyncResult> {
  const range = opts.range ?? lastNDays(store.lastSyncAt ? INCREMENTAL_DAYS : FIRST_SYNC_DAYS);
  const [run] = await db.insert(syncRuns).values({ storeId: store.id, rangeFrom: range.from, rangeTo: range.to }).returning();
  try {
    const c = connectorForStore(db, store);
    const [prods, sales, camp, ads] = await Promise.all([c.getProducts(), c.getSales(range), c.getCampaigns(), c.getAdPerformance(range)]);
    const salesRows = aggregate<SalesDaily, "orders" | "units" | "revenue" | "returns" | "sessions">(
      sales.filter((s) => s.date >= range.from && s.date <= range.to),
      (s) => `${s.date}|${s.sku}`,
      ["orders", "units", "revenue", "returns", "sessions"],
    );
    const adRows = aggregate<AdDaily, "impressions" | "clicks" | "spend" | "adSales" | "adOrders">(
      ads.filter((a) => a.date >= range.from && a.date <= range.to),
      (a) => `${a.date}|${a.campaignId}|${a.keywordId}|${a.searchTerm}|${a.sku}`,
      ["impressions", "clicks", "spend", "adSales", "adOrders"],
    );
    const uniqueProducts = Array.from(new Map(prods.map((p) => [p.sku, p])).values());
    const sid = store.id;

    await db.transaction(async (tx) => {
      await tx.delete(products).where(eq(products.storeId, sid));
      await insertBatched(uniqueProducts, (b) =>
        tx.insert(products).values(
          b.map((p) => ({
            storeId: sid,
            sku: p.sku,
            listingId: p.listingId,
            title: p.title,
            category: p.category,
            price: p.price,
            referralFeePct: p.referralFeePct,
            fulfilmentFee: p.fulfilmentFee,
            stock: Math.round(p.stock),
            inboundStock: Math.round(p.inboundStock),
            buyBoxPct: p.buyBoxPct,
            rank: p.rank,
            sourceCogs: p.cogs,
          })),
        ),
      );
      await tx.delete(salesDaily).where(and(eq(salesDaily.storeId, sid), between(salesDaily.date, range.from, range.to)));
      await insertBatched(salesRows, (b) => tx.insert(salesDaily).values(b.map((s) => ({ storeId: sid, date: s.date, sku: s.sku, orders: s.orders, units: s.units, revenue: s.revenue, returns: s.returns, sessions: s.sessions }))));
      await tx.delete(keywords).where(eq(keywords.storeId, sid));
      await tx.delete(campaigns).where(eq(campaigns.storeId, sid));
      const uniqCamps = Array.from(new Map(camp.campaigns.map((x) => [x.id, x])).values());
      const uniqKws = Array.from(new Map(camp.keywords.map((x) => [x.id, x])).values());
      await insertBatched(uniqCamps, (b) => tx.insert(campaigns).values(b.map((x) => ({ storeId: sid, id: x.id, name: x.name, type: x.type, state: x.state, dailyBudget: x.dailyBudget, targetAcos: x.targetAcos, skus: x.skus }))));
      await insertBatched(uniqKws, (b) => tx.insert(keywords).values(b.map((k) => ({ storeId: sid, id: k.id, campaignId: k.campaignId, adGroupId: k.adGroupId ?? null, text: k.text, matchType: k.matchType, bid: k.bid, state: k.state }))));
      await tx.delete(adDaily).where(and(eq(adDaily.storeId, sid), between(adDaily.date, range.from, range.to)));
      await insertBatched(adRows, (b) =>
        tx.insert(adDaily).values(b.map((a) => ({ storeId: sid, date: a.date, campaignId: a.campaignId, keywordId: a.keywordId, searchTerm: a.searchTerm, sku: a.sku, impressions: a.impressions, clicks: a.clicks, spend: a.spend, adSales: a.adSales, adOrders: a.adOrders }))),
      );
    });
    const counts = { products: uniqueProducts.length, salesRows: salesRows.length, campaigns: camp.campaigns.length, keywords: camp.keywords.length, adRows: adRows.length };
    const now = new Date();
    await db.update(syncRuns).set({ status: "ok", finishedAt: now, counts }).where(eq(syncRuns.id, run.id));
    await db.update(stores).set({ lastSyncAt: now, lastSyncStatus: "ok", lastSyncError: null }).where(eq(stores.id, sid));
    return { storeId: sid, status: "ok", counts };
  } catch (e) {
    const error = (e as Error).message.slice(0, 1000);
    await db.update(syncRuns).set({ status: "error", finishedAt: new Date(), error }).where(eq(syncRuns.id, run.id));
    // Keep lastSyncAt so the incremental window still applies; record the error for the UI.
    await db.update(stores).set({ lastSyncStatus: "error", lastSyncError: error }).where(eq(stores.id, store.id));
    return { storeId: store.id, status: "error", error };
  }
}

export async function syncWorkspace(db: DB, workspaceId: string, storeIds?: string[], range?: DateRange) {
  const list = await db.select().from(stores).where(eq(stores.workspaceId, workspaceId));
  const out: SyncResult[] = [];
  for (const s of list) if (s.source !== "none" && (!storeIds || storeIds.includes(s.id))) out.push(await syncStore(db, s, { range }));
  return out;
}

/** Stores not synced in the last `staleHours`, oldest first. */
export async function staleStores(db: DB, staleHours = 5, limit = 50) {
  const cutoff = new Date(Date.now() - staleHours * 3_600_000);
  return db
    .select()
    .from(stores)
    .where(and(ne(stores.source, "none"), or(isNull(stores.lastSyncAt), lt(stores.lastSyncAt, cutoff))))
    .orderBy(asc(stores.lastSyncAt))
    .limit(limit);
}

export async function lastRuns(db: DB, storeIds: string[]) {
  if (!storeIds.length) return [];
  return db.select().from(syncRuns).where(inArray(syncRuns.storeId, storeIds)).orderBy(asc(syncRuns.startedAt));
}


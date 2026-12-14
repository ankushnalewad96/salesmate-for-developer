import { and, between, eq, inArray } from "drizzle-orm";
import { lastNDays } from "../dates";
import type { DB } from "../db";
import { adDaily, campaigns, keywords, productCosts, products, salesDaily, stores } from "../db/schema";
import type { LoadedDataset } from "../data";
import type { Campaign, DateRange, Keyword, MarketplaceId, Product } from "../types";

/**
 * Reads a workspace's synced data. Every query is constrained to the store ids
 * of this workspace, which is what isolates one seller's data from another's.
 */
export async function loadWorkspaceDataset(db: DB, workspaceId: string, range: DateRange, marketplaces?: MarketplaceId[]): Promise<LoadedDataset & { storesNeverSynced: number }> {
  const all = await db.select().from(stores).where(eq(stores.workspaceId, workspaceId));
  const selected = all.filter((s) => !marketplaces || marketplaces.includes(s.marketplace));
  const ids = selected.map((s) => s.id);
  const mpOf = new Map(selected.map((s) => [s.id, s.marketplace]));
  const errors = selected.filter((s) => s.lastSyncStatus === "error").map((s) => `${s.name} sync failed: ${s.lastSyncError ?? "unknown error"}`);
  const storesNeverSynced = selected.filter((s) => !s.lastSyncAt).length;
  if (!ids.length) return { range, products: [], sales: [], campaigns: [], keywords: [], ads: [], errors, storesNeverSynced };

  const [prodRows, costRows, salesRows, campRows, kwRows, adRows] = await Promise.all([
    db.select().from(products).where(inArray(products.storeId, ids)),
    db.select().from(productCosts).where(inArray(productCosts.storeId, ids)),
    db.select().from(salesDaily).where(and(inArray(salesDaily.storeId, ids), between(salesDaily.date, range.from, range.to))),
    db.select().from(campaigns).where(inArray(campaigns.storeId, ids)),
    db.select().from(keywords).where(inArray(keywords.storeId, ids)),
    db.select().from(adDaily).where(and(inArray(adDaily.storeId, ids), between(adDaily.date, range.from, range.to))),
  ]);
  const cost = new Map(costRows.map((c) => [`${c.storeId}|${c.sku}`, c.cogs]));
  const mp = (storeId: string) => mpOf.get(storeId)!;

  return {
    range,
    errors,
    storesNeverSynced,
    products: prodRows.map(
      (p): Product => ({
        marketplace: mp(p.storeId),
        sku: p.sku,
        listingId: p.listingId,
        title: p.title || p.sku,
        category: p.category,
        price: p.price,
        cogs: cost.get(`${p.storeId}|${p.sku}`) ?? p.sourceCogs,
        referralFeePct: p.referralFeePct,
        fulfilmentFee: p.fulfilmentFee,
        stock: p.stock,
        inboundStock: p.inboundStock,
        buyBoxPct: p.buyBoxPct,
        rank: p.rank,
      }),
    ),
    sales: salesRows.map((s) => ({ date: s.date, marketplace: mp(s.storeId), sku: s.sku, orders: s.orders, units: s.units, revenue: s.revenue, returns: s.returns, sessions: s.sessions })),
    campaigns: campRows.map(
      (c): Campaign => ({ id: c.id, marketplace: mp(c.storeId), name: c.name, type: c.type as Campaign["type"], state: c.state as Campaign["state"], dailyBudget: c.dailyBudget, targetAcos: c.targetAcos, skus: c.skus }),
    ),
    keywords: kwRows.map(
      (k): Keyword => ({ id: k.id, marketplace: mp(k.storeId), campaignId: k.campaignId, adGroupId: k.adGroupId ?? undefined, text: k.text, matchType: k.matchType as Keyword["matchType"], bid: k.bid, state: k.state as Keyword["state"] }),
    ),
    ads: adRows.map((a) => ({ date: a.date, marketplace: mp(a.storeId), campaignId: a.campaignId, keywordId: a.keywordId, searchTerm: a.searchTerm, sku: a.sku, impressions: a.impressions, clicks: a.clicks, spend: a.spend, adSales: a.adSales, adOrders: a.adOrders })),
  };
}

/** Saves per-SKU costs; only for stores in the workspace. */
export async function saveProductCosts(db: DB, workspaceId: string, entries: { marketplace: MarketplaceId; sku: string; cogs: number }[]) {
  const ws = await db.select().from(stores).where(eq(stores.workspaceId, workspaceId));
  const byMp = new Map(ws.map((s) => [s.marketplace, s.id]));
  for (const e of entries) {
    const storeId = byMp.get(e.marketplace);
    if (!storeId || !Number.isFinite(e.cogs) || e.cogs < 0) continue;
    await db
      .insert(productCosts)
      .values({ storeId, sku: e.sku, cogs: e.cogs })
      .onConflictDoUpdate({ target: [productCosts.storeId, productCosts.sku], set: { cogs: e.cogs, updatedAt: new Date() } });
  }
}

export const defaultRuleRange = (days: number) => lastNDays(days);

import { and, eq, inArray } from "drizzle-orm";
import type { DB } from "../db";
import { tags } from "../db/schema";
import type { Dataset } from "../types";

export type EntityType = "campaign" | "product";
export interface TagIndex {
  /** every tag name in the workspace, sorted */
  all: string[];
  /** `${type}:${key}` -> tags */
  byEntity: Map<string, string[]>;
}

export async function tagsFor(db: DB, workspaceId: string): Promise<TagIndex> {
  const rows = await db.select().from(tags).where(eq(tags.workspaceId, workspaceId));
  const byEntity = new Map<string, string[]>();
  for (const r of rows) {
    const k = `${r.entityType}:${r.entityKey}`;
    byEntity.set(k, [...(byEntity.get(k) ?? []), r.tag].sort());
  }
  return { all: Array.from(new Set(rows.map((r) => r.tag))).sort((a, b) => a.localeCompare(b)), byEntity };
}

export const tagsOf = (idx: TagIndex, type: EntityType, key: string) => idx.byEntity.get(`${type}:${key}`) ?? [];

const clean = (t: string) => t.trim().replace(/\s+/g, " ").slice(0, 40);

export async function addTag(db: DB, workspaceId: string, type: EntityType, keys: string[], tag: string) {
  const t = clean(tag);
  if (!t) throw new Error("Enter a tag name");
  if (!keys.length) throw new Error("Tick at least one row to tag");
  await db
    .insert(tags)
    .values(keys.map((entityKey) => ({ workspaceId, entityType: type, entityKey, tag: t })))
    .onConflictDoNothing();
}

export async function removeTag(db: DB, workspaceId: string, type: EntityType, keys: string[], tag: string) {
  if (!keys.length) return;
  await db.delete(tags).where(and(eq(tags.workspaceId, workspaceId), eq(tags.entityType, type), inArray(tags.entityKey, keys), eq(tags.tag, clean(tag))));
}

/** Narrows a dataset to campaigns and products carrying `tag` (and the ads/sales that belong to them). */
export function applyTagFilter<T extends Dataset>(d: T, idx: TagIndex, tag: string | null): T {
  if (!tag) return d;
  const has = (type: EntityType, key: string) => tagsOf(idx, type, key).includes(tag);
  const campaigns = d.campaigns.filter((c) => has("campaign", c.id));
  const campaignIds = new Set(campaigns.map((c) => c.id));
  const skus = new Set(d.products.filter((p) => has("product", p.sku)).map((p) => p.sku));
  for (const c of campaigns) for (const s of c.skus) skus.add(s);
  // Campaigns advertising a tagged product count too.
  for (const c of d.campaigns) if (!campaignIds.has(c.id) && c.skus.some((s) => skus.has(s) && has("product", s))) campaignIds.add(c.id);
  return {
    ...d,
    campaigns: d.campaigns.filter((c) => campaignIds.has(c.id)),
    keywords: d.keywords.filter((k) => campaignIds.has(k.campaignId)),
    ads: d.ads.filter((a) => campaignIds.has(a.campaignId) || (a.sku && skus.has(a.sku) && has("product", a.sku))),
    products: d.products.filter((p) => skus.has(p.sku)),
    sales: d.sales.filter((s) => skus.has(s.sku)),
  };
}

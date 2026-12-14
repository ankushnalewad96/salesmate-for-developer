import { and, ilike, inArray, or, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { apiContext } from "@/lib/auth/session";
import { adDaily, campaigns, keywords, products, stores } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

export interface SearchHit {
  type: "Campaign" | "Product" | "Keyword" | "Search term";
  label: string;
  sub: string;
  href: string;
}

/** GET /api/search?q=… — campaigns, products, keywords and search terms in the current workspace (Ctrl+K). */
export async function GET(req: Request) {
  const ctx = await apiContext();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  if (q.length < 2) return NextResponse.json({ hits: [] });
  const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const ids = (await ctx.db.select({ id: stores.id }).from(stores).where(eq(stores.workspaceId, ctx.workspace.id))).map((s) => s.id);
  if (!ids.length) return NextResponse.json({ hits: [] });
  const enc = encodeURIComponent;
  const [c, p, k, t] = await Promise.all([
    ctx.db.selectDistinct({ name: campaigns.name, type: campaigns.type }).from(campaigns).where(and(inArray(campaigns.storeId, ids), ilike(campaigns.name, like))).limit(6),
    ctx.db.select({ sku: products.sku, title: products.title, listingId: products.listingId }).from(products).where(and(inArray(products.storeId, ids), or(ilike(products.title, like), ilike(products.sku, like), ilike(products.listingId, like)))).limit(6),
    ctx.db.selectDistinct({ text: keywords.text, matchType: keywords.matchType }).from(keywords).where(and(inArray(keywords.storeId, ids), ilike(keywords.text, like))).limit(5),
    ctx.db
      .select({ term: adDaily.searchTerm, spend: sql<number>`sum(${adDaily.spend})` })
      .from(adDaily)
      .where(and(inArray(adDaily.storeId, ids), ilike(adDaily.searchTerm, like)))
      .groupBy(adDaily.searchTerm)
      .orderBy(sql`sum(${adDaily.spend}) desc`)
      .limit(6),
  ]);
  const hits: SearchHit[] = [
    ...c.map((x) => ({ type: "Campaign" as const, label: x.name, sub: x.type, href: `/campaigns?q=${enc(x.name)}` })),
    ...p.map((x) => ({ type: "Product" as const, label: x.title || x.sku, sub: [x.sku, x.listingId].filter(Boolean).join(" · "), href: `/products?q=${enc(x.sku)}` })),
    ...k.map((x) => ({ type: "Keyword" as const, label: x.text, sub: x.matchType, href: `/targeting?q=${enc(x.text)}` })),
    ...t.filter((x) => x.term).map((x) => ({ type: "Search term" as const, label: x.term, sub: `₹${Math.round(Number(x.spend)).toLocaleString("en-IN")} spend`, href: `/search-terms?q=${enc(x.term)}` })),
  ];
  return NextResponse.json({ hits });
}

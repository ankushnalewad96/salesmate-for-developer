/** Pure parsers for Amazon report documents, kept separate so they can be unit tested. */
import { localDate, parseRecords, pick, toNumber } from "../csv";
import type { AdDaily, SalesDaily } from "../../types";
import type { SearchTermRow } from "./ads-api";

export interface ListingRow {
  sku: string;
  asin: string;
  title: string;
  price: number;
  quantity: number;
  fba: boolean;
  active: boolean;
}

/** GET_MERCHANT_LISTINGS_ALL_DATA (TSV) */
export function parseListings(tsv: string): ListingRow[] {
  return parseRecords(tsv, "\t")
    .map((r) => ({
      sku: pick(r, ["seller sku", "sku"]) ?? "",
      asin: pick(r, ["asin1", "asin"]) ?? "",
      title: pick(r, ["item name", "product name"]) ?? "",
      price: toNumber(pick(r, ["price"])),
      quantity: toNumber(pick(r, ["quantity"])),
      fba: (pick(r, ["fulfillment channel"]) ?? "DEFAULT").toUpperCase() !== "DEFAULT",
      active: (pick(r, ["status"]) ?? "Active").toLowerCase() === "active",
    }))
    .filter((r) => r.sku);
}

/**
 * GET_FLAT_FILE_ALL_ORDERS_DATA_BY_ORDER_DATE_GENERAL (TSV), one row per order item.
 * Cancelled items are dropped; `item-price` is the line total. Pending items have no
 * price yet, so they are valued at the listing price when one is known.
 */
export function parseOrders(tsv: string, listPrice: Map<string, number>, utcOffsetMinutes = 330): Omit<SalesDaily, "sessions" | "returns">[] {
  const byKey = new Map<string, { date: string; sku: string; orderIds: Set<string>; units: number; revenue: number }>();
  for (const r of parseRecords(tsv, "\t")) {
    const status = (pick(r, ["order status"]) ?? "").toLowerCase();
    const itemStatus = (pick(r, ["item status"]) ?? "").toLowerCase();
    if (status === "cancelled" || itemStatus === "cancelled") continue;
    const sku = pick(r, ["sku"]);
    const purchased = pick(r, ["purchase date"]);
    if (!sku || !purchased) continue;
    const date = localDate(purchased, utcOffsetMinutes);
    const qty = toNumber(pick(r, ["quantity", "quantity purchased"]));
    const price = toNumber(pick(r, ["item price"])) || qty * (listPrice.get(sku) ?? 0);
    const key = `${date}|${sku}`;
    const agg = byKey.get(key) ?? { date, sku, orderIds: new Set(), units: 0, revenue: 0 };
    agg.orderIds.add(pick(r, ["amazon order id", "order id"]) ?? `${key}:${agg.units}`);
    agg.units += qty;
    agg.revenue += price;
    byKey.set(key, agg);
  }
  return Array.from(byKey.values()).map((a) => ({ date: a.date, marketplace: "amazon" as const, sku: a.sku, orders: a.orderIds.size, units: a.units, revenue: Math.round(a.revenue * 100) / 100 }));
}

/** GET_FBA_FULFILLMENT_CUSTOMER_RETURNS_DATA (TSV) -> returned units by date|sku */
export function parseReturns(tsv: string, utcOffsetMinutes = 330): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of parseRecords(tsv, "\t")) {
    const sku = pick(r, ["sku"]);
    const d = pick(r, ["return date"]);
    if (!sku || !d) continue;
    const key = `${localDate(d, utcOffsetMinutes)}|${sku}`;
    out.set(key, (out.get(key) ?? 0) + toNumber(pick(r, ["quantity"])));
  }
  return out;
}

export interface TrafficBySku {
  sessions: number;
  buyBoxPct: number | null;
}

/** GET_SALES_AND_TRAFFIC_REPORT (JSON) with asinGranularity=SKU: totals over the period. */
export function parseSalesAndTraffic(json: string): Map<string, TrafficBySku> {
  const out = new Map<string, TrafficBySku>();
  if (!json) return out;
  const doc = JSON.parse(json) as {
    salesAndTrafficByAsin?: { sku?: string; trafficByAsin?: { sessions?: number; buyBoxPercentage?: number } }[];
  };
  for (const row of doc.salesAndTrafficByAsin ?? []) {
    if (!row.sku) continue;
    const prev = out.get(row.sku);
    const sessions = (prev?.sessions ?? 0) + (row.trafficByAsin?.sessions ?? 0);
    const bb = row.trafficByAsin?.buyBoxPercentage;
    out.set(row.sku, { sessions, buyBoxPct: bb == null ? (prev?.buyBoxPct ?? null) : bb / 100 });
  }
  return out;
}

/**
 * Maps search-term report rows to AdDaily. Auto-targeting rows are attributed to a
 * synthetic "(auto targeting)" keyword per ad group, whose bid is the ad group default bid.
 */
export function toAdDaily(rows: SearchTermRow[], adGroupSku: Map<string, string>, autoCampaigns: Set<string>): AdDaily[] {
  return rows.map((r) => {
    const campaignId = String(r.campaignId);
    const adGroupId = String(r.adGroupId);
    const auto = autoCampaigns.has(campaignId) || !r.keywordId;
    return {
      date: r.date,
      marketplace: "amazon",
      campaignId,
      keywordId: auto ? `adgroup:${adGroupId}` : String(r.keywordId),
      searchTerm: r.searchTerm,
      sku: adGroupSku.get(adGroupId) ?? "",
      impressions: r.impressions ?? 0,
      clicks: r.clicks ?? 0,
      spend: r.cost ?? 0,
      adSales: r.sales7d ?? 0,
      adOrders: r.purchases7d ?? 0,
    };
  });
}

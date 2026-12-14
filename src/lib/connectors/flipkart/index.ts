import { addDays } from "../../dates";
import type { AdDaily, DateRange, Product, ProposedAction, SalesDaily } from "../../types";
import { chunkRange, mapLimit } from "../chunk";
import { localDate } from "../csv";
import type { HttpOptions } from "../http";
import { EmptyReportSource, type ReportSource } from "../report-source";
import { simulated, type MarketplaceConnector } from "../types";
import { parseFlipkartAdsReport } from "./ads-report";
import { FlipkartClient, type FlipkartCredentials, type FlipkartOrderItem } from "./client";

const PRE = ["APPROVED", "PACKING_IN_PROGRESS", "PACKED", "FORM_FAILED", "READY_TO_DISPATCH"];
const POST = ["SHIPPED", "DELIVERED", "PICKUP_COMPLETE"];
const RETURN_STATES = new Set(["RETURN_REQUESTED", "RETURNED"]);

/** Groups order items by IST order date and SKU. */
export function aggregateFlipkartOrders(items: FlipkartOrderItem[], range: DateRange): Omit<SalesDaily, "sessions">[] {
  const seen = new Set<string>();
  const by = new Map<string, { date: string; sku: string; orders: Set<string>; units: number; revenue: number; returns: number }>();
  for (const it of items) {
    if (seen.has(it.orderItemId)) continue;
    seen.add(it.orderItemId);
    if (it.status === "CANCELLED") continue;
    const date = localDate(it.orderDate, 330);
    if (date < range.from || date > range.to) continue;
    const key = `${date}|${it.sku}`;
    const a = by.get(key) ?? { date, sku: it.sku, orders: new Set(), units: 0, revenue: 0, returns: 0 };
    a.orders.add(it.orderId);
    a.units += it.quantity;
    a.revenue += it.priceComponents?.sellingPrice ?? it.priceComponents?.totalPrice ?? 0;
    if (RETURN_STATES.has(it.status)) a.returns += it.quantity;
    by.set(key, a);
  }
  return Array.from(by.values()).map((a) => ({ date: a.date, marketplace: "flipkart" as const, sku: a.sku, orders: a.orders.size, units: a.units, revenue: a.revenue, returns: a.returns }));
}

/**
 * Flipkart adapter: orders and listings/stock from the Seller API v3; ads from
 * Flipkart Ads report exports (no public ads API). Bid changes are returned as a
 * checklist (adWrites = false).
 */
export class FlipkartConnector implements MarketplaceConnector {
  id = "flipkart" as const;
  name = "Flipkart";
  currency = "INR" as const;
  capabilities = { sales: true, inventory: true, ads: true, adWrites: false, buyBox: false };
  private client: FlipkartClient;
  private items = new Map<string, Promise<FlipkartOrderItem[]>>();

  constructor(
    private creds: FlipkartCredentials,
    private reports: ReportSource = new EmptyReportSource(),
    http: HttpOptions = {},
  ) {
    this.client = new FlipkartClient(creds, http);
  }

  mode() {
    return "live" as const;
  }

  private orderItems(range: DateRange) {
    const key = `${range.from}|${range.to}`;
    if (!this.items.has(key)) {
      this.items.set(
        key,
        (async () => {
          // The filter API returns at most 5,000 records per search, so query week by week.
          const windows = chunkRange(range, 7);
          const shipments = await mapLimit(windows, 2, async (w) => {
            const from = `${w.from}T00:00:00`;
            const to = `${addDays(w.to, 1)}T00:00:00`; // IST, no timezone = IST per API docs
            const [pre, post] = await Promise.all([this.client.searchShipments("preDispatch", PRE, from, to), this.client.searchShipments("postDispatch", POST, from, to)]);
            return [...pre, ...post];
          });
          return shipments.flat().flatMap((s) => s.orderItems ?? []);
        })(),
      );
    }
    return this.items.get(key)!;
  }

  async getSales(range: DateRange): Promise<SalesDaily[]> {
    return aggregateFlipkartOrders(await this.orderItems(range), range).map((r) => ({ ...r, sessions: 0 }));
  }

  async getProducts(): Promise<Product[]> {
    // The Listing API is looked up by SKU, so we take SKUs seen in the last 90 days of orders plus ads reports.
    const end = addDays(new Date().toISOString().slice(0, 10), -1);
    const items = await this.orderItems({ from: addDays(end, -89), to: end });
    const titles = new Map<string, string>();
    for (const it of items) titles.set(it.sku, titles.get(it.sku) ?? it.fsn ?? it.sku);
    const adSkus = (await this.adsData()).ads.map((a) => a.sku).filter(Boolean);
    const skus = Array.from(new Set([...titles.keys(), ...adSkus]));
    const listings = await this.client.getListings(skus);
    return skus.map((sku) => {
      const l = listings.get(sku);
      const price = l?.price?.selling_price ?? 0;
      return {
        marketplace: "flipkart",
        sku,
        listingId: l?.product_id ?? titles.get(sku) ?? sku,
        title: sku,
        category: "",
        price,
        cogs: 0,
        referralFeePct: this.creds.defaultCommissionPct ?? 0.14,
        fulfilmentFee: this.creds.defaultFulfilmentFee ?? 70,
        stock: (l?.locations ?? []).reduce((s, x) => s + (x.inventory ?? 0), 0),
        inboundStock: 0,
        buyBoxPct: null,
        rank: null,
      };
    });
  }

  private adsCache?: Promise<ReturnType<typeof parseFlipkartAdsReport>>;
  private adsData() {
    this.adsCache ??= this.reports.list("flipkart_ads").then((files) => {
      const parts = files.map((f) => parseFlipkartAdsReport(f.content));
      // Later files win for the same date/campaign/keyword (re-exports overlap).
      const ads = new Map<string, AdDaily>();
      for (const p of parts) for (const a of p.ads) ads.set(`${a.date}|${a.campaignId}|${a.keywordId}|${a.sku}`, a);
      const campaigns = new Map(parts.flatMap((p) => p.campaigns).map((c) => [c.id, c]));
      const keywords = new Map(parts.flatMap((p) => p.keywords).map((k) => [k.id, k]));
      return { campaigns: Array.from(campaigns.values()), keywords: Array.from(keywords.values()), ads: Array.from(ads.values()) };
    });
    return this.adsCache;
  }

  async getCampaigns() {
    const { campaigns, keywords } = await this.adsData();
    return { campaigns, keywords };
  }

  async getAdPerformance(range: DateRange) {
    return (await this.adsData()).ads.filter((a) => a.date >= range.from && a.date <= range.to);
  }

  async applyActions(actions: ProposedAction[]) {
    return simulated(actions, "Flipkart Ads has no write API: apply this change in the Flipkart Ads console");
  }
}

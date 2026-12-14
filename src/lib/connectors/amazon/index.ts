import { addDays, today } from "../../dates";
import type { ActionLogEntry, AdDaily, Campaign, DateRange, Keyword, Product, ProposedAction, SalesDaily } from "../../types";
import { chunkRange, mapLimit } from "../chunk";
import type { HttpOptions } from "../http";
import { simulated, type MarketplaceConnector } from "../types";
import { AdsApiClient, type MultiStatus } from "./ads-api";
import { hasAdsCredentials, type AmazonCredentials } from "./config";
import { parseListings, parseOrders, parseReturns, parseSalesAndTraffic, toAdDaily, type ListingRow } from "./parse";
import { SpApiClient } from "./sp-api";

/** Used until the Product Fees API answers for a SKU (typical amazon.in referral + easy ship). */
const FALLBACK_REFERRAL_PCT = 0.15;
const FALLBACK_FULFILMENT_FEE = 70;

export interface AmazonConnectorOptions {
  http?: HttpOptions;
  pollIntervalMs?: number;
  /** Max SKUs to look up fees/rank for per sync (Fees API allows ~1 request/second) */
  maxFeeLookups?: number;
}

const startOfDay = (d: string, offsetMin: number) => new Date(Date.parse(`${d}T00:00:00Z`) - offsetMin * 60_000);

/**
 * Amazon adapter using the Selling Partner API (orders, traffic, listings, FBA
 * inventory, fees, sales rank) and the Amazon Ads API v3 (Sponsored Products
 * campaigns, keywords, search-term reports, bid/budget/negative writes).
 */
export class AmazonConnector implements MarketplaceConnector {
  id = "amazon" as const;
  name = "Amazon";
  currency = "INR" as const;
  capabilities;
  private sp: SpApiClient;
  private ads: AdsApiClient | null;
  private offset: number;
  private listings?: Promise<ListingRow[]>;
  private adStructure?: Promise<{ campaigns: Campaign[]; keywords: Keyword[]; adGroupSku: Map<string, string>; auto: Set<string> }>;

  constructor(
    private creds: AmazonCredentials,
    private opts: AmazonConnectorOptions = {},
  ) {
    const pollOpts = opts.pollIntervalMs != null ? { intervalMs: opts.pollIntervalMs } : {};
    this.sp = new SpApiClient(creds, opts.http, pollOpts);
    this.ads = hasAdsCredentials(creds) ? new AdsApiClient(creds, opts.http, pollOpts) : null;
    this.offset = creds.utcOffsetMinutes ?? 330;
    this.capabilities = { sales: true, inventory: true, ads: this.ads != null, adWrites: this.ads != null, buyBox: true };
  }

  mode() {
    return "live" as const;
  }

  private getListings() {
    this.listings ??= this.sp
      .runReport("GET_MERCHANT_LISTINGS_ALL_DATA", new Date(Date.now() - 86_400_000), new Date())
      .then(parseListings);
    return this.listings;
  }

  async getProducts(): Promise<Product[]> {
    const listings = (await this.getListings()).filter((l) => l.active || l.quantity > 0);
    const fba = listings.some((l) => l.fba) ? await this.sp.getInventorySummaries() : [];
    const fbaBySku = new Map(fba.map((s) => [s.sellerSku, s]));
    // Buy Box share for the last 30 days
    const end = addDays(today(), -1);
    const traffic = parseSalesAndTraffic(
      await this.sp
        .runReport("GET_SALES_AND_TRAFFIC_REPORT", startOfDay(addDays(end, -29), this.offset), startOfDay(addDays(end, 1), this.offset), { dateGranularity: "DAY", asinGranularity: "SKU" })
        .catch(() => ""),
    );
    const limit = this.opts.maxFeeLookups ?? 200;
    const extras = await mapLimit(listings.map((l, i) => ({ l, i })), 1, async ({ l, i }) => {
      if (i >= limit || l.price <= 0) return { fee: null, rank: null };
      const [fee, rank] = await Promise.all([
        this.sp.getFeeEstimate(l.sku, l.price, l.fba).catch(() => null),
        l.asin ? this.sp.getSalesRank(l.asin).catch(() => null) : Promise.resolve(null),
      ]);
      return { fee, rank };
    });
    return listings.map((l, i) => {
      const inv = fbaBySku.get(l.sku)?.inventoryDetails;
      const fee = extras[i].fee;
      return {
        marketplace: "amazon",
        sku: l.sku,
        listingId: l.asin,
        title: l.title,
        category: "",
        price: l.price,
        cogs: 0, // set per SKU in product costs
        referralFeePct: fee && l.price > 0 ? fee.referralFee / l.price : FALLBACK_REFERRAL_PCT,
        fulfilmentFee: fee ? fee.otherFees : FALLBACK_FULFILMENT_FEE,
        stock: l.fba ? (inv?.fulfillableQuantity ?? 0) : l.quantity,
        inboundStock: inv ? (inv.inboundWorkingQuantity ?? 0) + (inv.inboundShippedQuantity ?? 0) + (inv.inboundReceivingQuantity ?? 0) : 0,
        buyBoxPct: traffic.get(l.sku)?.buyBoxPct ?? null,
        rank: extras[i].rank,
      };
    });
  }

  async getSales(range: DateRange): Promise<SalesDaily[]> {
    const listPrice = new Map((await this.getListings().catch(() => [])).map((l) => [l.sku, l.price]));
    const from = startOfDay(range.from, this.offset);
    const to = startOfDay(addDays(range.to, 1), this.offset);
    // Orders report windows are limited to 30 days.
    const orderDocs = await mapLimit(chunkRange(range, 30), 2, (w) =>
      this.sp.runReport("GET_FLAT_FILE_ALL_ORDERS_DATA_BY_ORDER_DATE_GENERAL", startOfDay(w.from, this.offset), startOfDay(addDays(w.to, 1), this.offset)),
    );
    const rows = orderDocs.flatMap((d) => parseOrders(d, listPrice, this.offset)).filter((r) => r.date >= range.from && r.date <= range.to);
    const [returnsDoc, trafficDoc] = await Promise.all([
      this.sp.runReport("GET_FBA_FULFILLMENT_CUSTOMER_RETURNS_DATA", from, to).catch(() => ""),
      this.sp.runReport("GET_SALES_AND_TRAFFIC_REPORT", from, to, { dateGranularity: "DAY", asinGranularity: "SKU" }).catch(() => ""),
    ]);
    const returns = parseReturns(returnsDoc, this.offset);
    const traffic = parseSalesAndTraffic(trafficDoc);
    // The traffic report gives sessions per SKU for the whole period; spread them over days by units sold.
    const unitsBySku = new Map<string, number>();
    for (const r of rows) unitsBySku.set(r.sku, (unitsBySku.get(r.sku) ?? 0) + r.units);
    return rows.map((r) => ({
      ...r,
      returns: returns.get(`${r.date}|${r.sku}`) ?? 0,
      sessions: Math.round(((traffic.get(r.sku)?.sessions ?? 0) * r.units) / (unitsBySku.get(r.sku) || 1)),
    }));
  }

  private loadAdStructure() {
    if (!this.ads) throw new Error("Amazon Ads credentials are not configured");
    const ads = this.ads;
    this.adStructure ??= (async () => {
      const [camps, groups, kws, productAds] = await Promise.all([ads.listCampaigns(), ads.listAdGroups(), ads.listKeywords(), ads.listProductAds()]);
      const adGroupSku = new Map<string, string>();
      const skusByCampaign = new Map<string, Set<string>>();
      for (const pa of productAds) {
        if (!pa.sku) continue;
        if (!adGroupSku.has(String(pa.adGroupId))) adGroupSku.set(String(pa.adGroupId), pa.sku);
        const set = skusByCampaign.get(String(pa.campaignId)) ?? new Set<string>();
        set.add(pa.sku);
        skusByCampaign.set(String(pa.campaignId), set);
      }
      const auto = new Set(camps.filter((c) => c.targetingType === "AUTO").map((c) => String(c.campaignId)));
      const campaigns: Campaign[] = camps.map((c) => ({
        id: String(c.campaignId),
        marketplace: "amazon",
        name: c.name,
        type: "Sponsored Products",
        state: c.state === "ENABLED" ? "enabled" : "paused",
        dailyBudget: c.budget?.budget ?? 0,
        targetAcos: 0.25,
        skus: Array.from(skusByCampaign.get(String(c.campaignId)) ?? []),
      }));
      const keywords: Keyword[] = [
        ...kws.map((k) => ({
          id: String(k.keywordId),
          marketplace: "amazon" as const,
          campaignId: String(k.campaignId),
          adGroupId: String(k.adGroupId),
          text: k.keywordText,
          matchType: k.matchType.toLowerCase() as Keyword["matchType"],
          bid: k.bid ?? groups.find((g) => String(g.adGroupId) === String(k.adGroupId))?.defaultBid ?? 0,
          state: k.state === "ENABLED" ? ("enabled" as const) : ("paused" as const),
        })),
        ...groups
          .filter((g) => auto.has(String(g.campaignId)))
          .map((g) => ({
            id: `adgroup:${g.adGroupId}`,
            marketplace: "amazon" as const,
            campaignId: String(g.campaignId),
            adGroupId: String(g.adGroupId),
            text: "(auto targeting)",
            matchType: "auto" as const,
            bid: g.defaultBid,
            state: g.state === "ENABLED" ? ("enabled" as const) : ("paused" as const),
          })),
      ];
      return { campaigns, keywords, adGroupSku, auto };
    })();
    return this.adStructure;
  }

  async getCampaigns() {
    if (!this.ads) return { campaigns: [], keywords: [] };
    const { campaigns, keywords } = await this.loadAdStructure();
    return { campaigns, keywords };
  }

  async getAdPerformance(range: DateRange): Promise<AdDaily[]> {
    if (!this.ads) return [];
    const { adGroupSku, auto } = await this.loadAdStructure();
    // Search-term data is kept ~95 days; report windows are capped at 31 days.
    const earliest = addDays(today(), -95);
    const clipped = { from: range.from < earliest ? earliest : range.from, to: range.to };
    if (clipped.from > clipped.to) return [];
    const windows = await mapLimit(chunkRange(clipped, 31), 2, (w) => this.ads!.searchTermReport(w.from, w.to));
    return toAdDaily(windows.flat(), adGroupSku, auto);
  }

  async applyActions(actions: ProposedAction[]): Promise<ActionLogEntry[]> {
    if (!this.ads) return simulated(actions, "Amazon Ads API is not connected; apply manually");
    const ads = this.ads;
    const { keywords, campaigns } = await this.loadAdStructure();
    const appliedAt = new Date().toISOString();
    const results: ActionLogEntry[] = [];
    const record = (batch: ProposedAction[], status: MultiStatus | Error) => {
      batch.forEach((a, i) => {
        if (status instanceof Error) {
          results.push({ ...a, appliedAt, status: "failed", message: status.message });
          return;
        }
        const err = status.error?.find((e) => e.index === i);
        results.push({ ...a, appliedAt, status: err ? "failed" : "applied", message: err ? JSON.stringify(err.errors).slice(0, 300) : undefined });
      });
    };
    const run = async (batch: ProposedAction[], fn: () => Promise<MultiStatus>) => {
      if (!batch.length) return;
      try {
        record(batch, await fn());
      } catch (e) {
        record(batch, e as Error);
      }
    };

    const bidKw = actions.filter((a) => a.action === "set_bid" && !a.entityId.startsWith("adgroup:"));
    const bidAg = actions.filter((a) => a.action === "set_bid" && a.entityId.startsWith("adgroup:"));
    const pauseKw = actions.filter((a) => a.action === "pause" && a.entityType === "keyword" && !a.entityId.startsWith("adgroup:"));
    const pauseCamp = actions.filter((a) => a.action === "pause" && a.entityType === "campaign");
    const enableCamp = actions.filter((a) => a.action === "enable" && a.entityType === "campaign");
    const budget = actions.filter((a) => a.action === "set_budget");
    const negatives = actions.filter((a) => a.action === "add_negative");
    const creates = actions.filter((a) => a.action === "create_keyword");
    const handled = new Set([...bidKw, ...bidAg, ...pauseKw, ...pauseCamp, ...enableCamp, ...budget, ...negatives, ...creates]);

    await run(bidKw, () => ads.updateKeywords(bidKw.map((a) => ({ keywordId: a.entityId, bid: Number(a.to) }))));
    await run(bidAg, () => ads.updateAdGroups(bidAg.map((a) => ({ adGroupId: a.entityId.slice("adgroup:".length), defaultBid: Number(a.to) }))));
    await run(pauseKw, () => ads.updateKeywords(pauseKw.map((a) => ({ keywordId: a.entityId, state: "PAUSED" as const }))));
    await run(pauseCamp, () => ads.updateCampaigns(pauseCamp.map((a) => ({ campaignId: a.entityId, state: "PAUSED" as const }))));
    await run(enableCamp, () => ads.updateCampaigns(enableCamp.map((a) => ({ campaignId: a.entityId, state: "ENABLED" as const }))));
    await run(budget, () => ads.updateCampaigns(budget.map((a) => ({ campaignId: a.entityId, budget: { budget: Number(a.to), budgetType: "DAILY" as const } }))));
    await run(negatives, () =>
      ads.createCampaignNegatives(
        negatives.map((a) => {
          const i = a.entityId.indexOf(":");
          return { campaignId: a.entityId.slice(0, i), keywordText: a.entityId.slice(i + 1) };
        }),
      ),
    );

    // Harvested terms go into a manual campaign that already advertises the same SKU.
    for (const a of creates) {
      const target = keywords.find((k) => k.matchType !== "auto" && k.adGroupId && campaigns.some((c) => c.id === k.campaignId && a.sku != null && c.skus.includes(a.sku)));
      if (!target) {
        results.push({ ...a, appliedAt, status: "failed", message: "No manual campaign advertises this SKU; create one, then re-run" });
        continue;
      }
      await run([a], () => ads.createKeywords([{ campaignId: target.campaignId, adGroupId: target.adGroupId!, keywordText: a.entityName, bid: Number(a.to) }]));
    }

    for (const a of actions) if (!handled.has(a)) results.push({ ...a, appliedAt, status: "failed", message: "Unsupported action for Amazon" });
    return results;
  }
}

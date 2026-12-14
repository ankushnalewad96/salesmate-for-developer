/**
 * Flipkart Ads has no public API. Sellers download campaign / keyword (search
 * query) reports from the Flipkart Ads console as CSV; this maps them onto
 * campaigns, keywords and AdDaily rows. Column names vary between report types
 * and over time, so each field accepts several header aliases.
 */
import { parseFlexibleDate, parseRecords, pick, toNumber } from "../csv";
import type { AdDaily, Campaign, Keyword } from "../../types";

const F = {
  date: ["date", "day", "report date"],
  campaignId: ["campaign id"],
  campaignName: ["campaign name", "campaign"],
  budget: ["daily budget*", "budget*"],
  keyword: ["query", "search query", "search term", "keyword", "keyword name"],
  matchType: ["match type"],
  bid: ["bid*", "cpc bid*", "max cpc*"],
  sku: ["fsn", "fsn id", "product id", "sku", "listing id"],
  impressions: ["views", "impressions"],
  clicks: ["clicks"],
  spend: ["ad spend*", "spend*", "cost*", "budget spent*"],
  directUnits: ["direct units sold", "direct units"],
  indirectUnits: ["indirect units sold", "indirect units"],
  units: ["units sold", "orders", "conversions", "total converted units"],
  directRevenue: ["direct revenue*"],
  indirectRevenue: ["indirect revenue*"],
  revenue: ["revenue*", "total revenue*", "sales*", "gmv*"],
};

export function parseFlipkartAdsReport(csv: string): { campaigns: Campaign[]; keywords: Keyword[]; ads: AdDaily[] } {
  const campaigns = new Map<string, Campaign>();
  const keywords = new Map<string, Keyword>();
  const ads: AdDaily[] = [];
  for (const r of parseRecords(csv)) {
    const date = parseFlexibleDate(pick(r, F.date));
    const campaignName = pick(r, F.campaignName) ?? "Flipkart Ads";
    const campaignId = pick(r, F.campaignId) ?? `fk:${campaignName}`;
    if (!date) continue;
    const sku = pick(r, F.sku) ?? "";
    const term = pick(r, F.keyword) ?? "(all placements)";
    const kwId = `${campaignId}:${term.toLowerCase()}`;
    if (!campaigns.has(campaignId)) {
      campaigns.set(campaignId, { id: campaignId, marketplace: "flipkart", name: campaignName, type: "Product Listing Ads", state: "enabled", dailyBudget: toNumber(pick(r, F.budget)), targetAcos: 0.25, skus: [] });
    }
    const c = campaigns.get(campaignId)!;
    if (sku && !c.skus.includes(sku)) c.skus.push(sku);
    if (!keywords.has(kwId)) {
      const mt = (pick(r, F.matchType) ?? "").toLowerCase();
      keywords.set(kwId, {
        id: kwId,
        marketplace: "flipkart",
        campaignId,
        text: term,
        matchType: mt.includes("exact") ? "exact" : mt.includes("phrase") ? "phrase" : mt.includes("broad") ? "broad" : "auto",
        bid: toNumber(pick(r, F.bid)),
        state: "enabled",
      });
    }
    const direct = pick(r, F.directUnits);
    const units = direct != null ? toNumber(direct) + toNumber(pick(r, F.indirectUnits)) : toNumber(pick(r, F.units));
    const dRev = pick(r, F.directRevenue);
    const revenue = dRev != null ? toNumber(dRev) + toNumber(pick(r, F.indirectRevenue)) : toNumber(pick(r, F.revenue));
    ads.push({
      date,
      marketplace: "flipkart",
      campaignId,
      keywordId: kwId,
      searchTerm: term,
      sku,
      impressions: toNumber(pick(r, F.impressions)),
      clicks: toNumber(pick(r, F.clicks)),
      spend: toNumber(pick(r, F.spend)),
      adOrders: units,
      adSales: revenue,
    });
  }
  return { campaigns: Array.from(campaigns.values()), keywords: Array.from(keywords.values()), ads };
}

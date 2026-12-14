export type MarketplaceId = "amazon" | "flipkart" | "meesho";

export const MARKETPLACES: MarketplaceId[] = ["amazon", "flipkart", "meesho"];

export interface Product {
  marketplace: MarketplaceId;
  sku: string;
  /** Marketplace listing id: ASIN on Amazon, FSN on Flipkart, catalog id on Meesho */
  listingId: string;
  title: string;
  category: string;
  price: number;
  /** Landed cost per unit */
  cogs: number;
  /** Marketplace commission as a fraction of selling price */
  referralFeePct: number;
  /** Fixed fulfilment + closing fee per unit */
  fulfilmentFee: number;
  stock: number;
  inboundStock: number;
  /** Share of page views where this seller holds the Buy Box (Amazon/Flipkart), 0..1 */
  buyBoxPct: number | null;
  /** Best seller rank in its category, lower is better */
  rank: number | null;
}

export interface SalesDaily {
  date: string; // YYYY-MM-DD
  marketplace: MarketplaceId;
  sku: string;
  orders: number;
  units: number;
  revenue: number;
  returns: number;
  sessions: number;
}

export type CampaignType =
  | "Sponsored Products"
  | "Sponsored Brands"
  | "Sponsored Display"
  | "Product Listing Ads"
  | "Display Ads";

export interface Campaign {
  id: string;
  marketplace: MarketplaceId;
  name: string;
  type: CampaignType;
  state: "enabled" | "paused";
  dailyBudget: number;
  targetAcos: number;
  skus: string[];
}

export type MatchType = "exact" | "phrase" | "broad" | "auto";

export interface Keyword {
  id: string;
  marketplace: MarketplaceId;
  campaignId: string;
  /** Marketplace ad group id, where the marketplace has ad groups */
  adGroupId?: string;
  text: string;
  matchType: MatchType;
  bid: number;
  state: "enabled" | "paused";
}

/** One row of a search-term report: what shoppers typed, mapped to the keyword that matched. */
export interface AdDaily {
  date: string;
  marketplace: MarketplaceId;
  campaignId: string;
  keywordId: string;
  searchTerm: string;
  sku: string;
  impressions: number;
  clicks: number;
  spend: number;
  adSales: number;
  adOrders: number;
}

export interface DateRange {
  from: string; // inclusive YYYY-MM-DD
  to: string; // inclusive YYYY-MM-DD
}

export interface Dataset {
  range: DateRange;
  products: Product[];
  sales: SalesDaily[];
  campaigns: Campaign[];
  keywords: Keyword[];
  ads: AdDaily[];
}

/** A change the automation engine proposes, and a connector can apply. */
export interface ProposedAction {
  ruleId: string;
  marketplace: MarketplaceId;
  entityType: "keyword" | "campaign" | "negative_keyword" | "new_keyword";
  entityId: string;
  entityName: string;
  /** SKU the action relates to, when known (used to place harvested keywords) */
  sku?: string;
  action: "set_bid" | "pause" | "enable" | "set_budget" | "add_negative" | "create_keyword";
  from: string | number | null;
  to: string | number | null;
  reason: string;
}

export interface ActionLogEntry extends ProposedAction {
  appliedAt: string;
  status: "applied" | "simulated" | "failed";
  message?: string;
}

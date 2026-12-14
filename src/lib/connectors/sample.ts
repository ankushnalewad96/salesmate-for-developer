import type { DateRange, MarketplaceId, ProposedAction } from "../types";
import { sampleAds, sampleCampaigns, sampleProducts, sampleSales, PROFILES } from "./sample-data";
import { simulated, type MarketplaceConnector } from "./types";

const NAMES: Record<MarketplaceId, string> = { amazon: "Amazon", flipkart: "Flipkart", meesho: "Meesho" };

/** Serves deterministic demo data for a marketplace that has no credentials yet. */
export class SampleConnector implements MarketplaceConnector {
  currency = "INR" as const;
  name: string;
  capabilities;
  constructor(public id: MarketplaceId) {
    this.name = NAMES[id];
    const ads = PROFILES[id].hasAds;
    this.capabilities = { sales: true, inventory: true, ads, adWrites: ads, buyBox: PROFILES[id].hasBuyBox };
  }
  mode() {
    return "sample" as const;
  }
  async getProducts() {
    return sampleProducts(this.id);
  }
  async getSales(range: DateRange) {
    return sampleSales(this.id, range);
  }
  async getCampaigns() {
    return sampleCampaigns(this.id);
  }
  async getAdPerformance(range: DateRange) {
    return sampleAds(this.id, range);
  }
  async applyActions(actions: ProposedAction[]) {
    return simulated(actions, "Sample mode: no change sent to marketplace");
  }
}

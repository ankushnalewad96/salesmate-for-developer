import type { ActionLogEntry, DateRange, MarketplaceId, ProposedAction } from "../types";
import { sampleAds, sampleCampaigns, sampleProducts, sampleSales } from "./sample-data";
import { credentialsPresent, NotConnectedError, type ConnectorCapabilities, type MarketplaceConnector } from "./types";

/**
 * Shared behaviour: serve sample data until credentials are configured, then
 * delegate to the live* methods each adapter overrides.
 */
export abstract class BaseConnector implements MarketplaceConnector {
  abstract id: MarketplaceId;
  abstract name: string;
  abstract capabilities: ConnectorCapabilities;
  abstract requiredCredentials: string[];
  currency = "INR" as const;

  mode(): "live" | "sample" {
    return credentialsPresent(this.requiredCredentials) ? "live" : "sample";
  }

  async getProducts() {
    return this.mode() === "live" ? this.liveProducts() : sampleProducts(this.id);
  }
  async getSales(range: DateRange) {
    return this.mode() === "live" ? this.liveSales(range) : sampleSales(this.id, range);
  }
  async getCampaigns() {
    if (!this.capabilities.ads) return { campaigns: [], keywords: [] };
    return this.mode() === "live" ? this.liveCampaigns() : sampleCampaigns(this.id);
  }
  async getAdPerformance(range: DateRange) {
    if (!this.capabilities.ads) return [];
    return this.mode() === "live" ? this.liveAdPerformance(range) : sampleAds(this.id, range);
  }
  async applyActions(actions: ProposedAction[]): Promise<ActionLogEntry[]> {
    const appliedAt = new Date().toISOString();
    if (this.mode() === "sample" || !this.capabilities.adWrites) {
      return actions.map((a) => ({
        ...a,
        appliedAt,
        status: "simulated" as const,
        message: this.capabilities.adWrites ? "Sample mode: no change sent to marketplace" : `${this.name} has no ads write API; apply manually`,
      }));
    }
    return this.liveApply(actions, appliedAt);
  }

  protected liveProducts(): Promise<Awaited<ReturnType<MarketplaceConnector["getProducts"]>>> {
    throw new NotConnectedError(this.name, "catalog/inventory");
  }
  protected liveSales(_range: DateRange): ReturnType<MarketplaceConnector["getSales"]> {
    throw new NotConnectedError(this.name, "sales");
  }
  protected liveCampaigns(): ReturnType<MarketplaceConnector["getCampaigns"]> {
    throw new NotConnectedError(this.name, "campaign");
  }
  protected liveAdPerformance(_range: DateRange): ReturnType<MarketplaceConnector["getAdPerformance"]> {
    throw new NotConnectedError(this.name, "ad report");
  }
  protected liveApply(_actions: ProposedAction[], _appliedAt: string): Promise<ActionLogEntry[]> {
    throw new NotConnectedError(this.name, "ad write");
  }
}

import type { ActionLogEntry, AdDaily, Campaign, DateRange, Keyword, MarketplaceId, Product, ProposedAction, SalesDaily } from "../types";

export interface ConnectorCapabilities {
  sales: boolean;
  inventory: boolean;
  ads: boolean;
  /** Can push bid / budget / state changes back to the marketplace */
  adWrites: boolean;
  buyBox: boolean;
}

/**
 * Every marketplace integration implements this interface. The rest of the app
 * (sync, KPIs, rules, alerts, UI) only talks to marketplaces through it, so adding a
 * marketplace (Myntra, Ajio, JioMart, Shopify, ...) means writing one adapter.
 */
export interface MarketplaceConnector {
  id: MarketplaceId;
  name: string;
  currency: "INR";
  capabilities: ConnectorCapabilities;
  /** "live" talks to the marketplace; "sample" serves built-in demo data */
  mode(): "live" | "sample";

  getProducts(): Promise<Product[]>;
  getSales(range: DateRange): Promise<SalesDaily[]>;
  getCampaigns(): Promise<{ campaigns: Campaign[]; keywords: Keyword[] }>;
  getAdPerformance(range: DateRange): Promise<AdDaily[]>;
  applyActions(actions: ProposedAction[]): Promise<ActionLogEntry[]>;
}

export class ConnectorError extends Error {
  constructor(
    public marketplace: string,
    message: string,
    public status?: number,
  ) {
    super(`${marketplace}: ${message}`);
  }
}

/** Shared helper: mark every action as not sent, with a reason. */
export function simulated(actions: ProposedAction[], message: string): ActionLogEntry[] {
  const appliedAt = new Date().toISOString();
  return actions.map((a) => ({ ...a, appliedAt, status: "simulated" as const, message }));
}

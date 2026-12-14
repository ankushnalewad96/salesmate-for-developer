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
 * (KPIs, rules, alerts, UI) only ever talks to connectors through it, so adding a
 * new marketplace (Myntra, Ajio, JioMart, Shopify, ...) means writing one adapter.
 */
export interface MarketplaceConnector {
  id: MarketplaceId;
  name: string;
  currency: "INR";
  capabilities: ConnectorCapabilities;
  /** "live" when credentials are configured, otherwise "sample" (built-in demo data) */
  mode(): "live" | "sample";
  /** Env vars that must be set to switch this connector to live mode */
  requiredCredentials: string[];

  getProducts(): Promise<Product[]>;
  getSales(range: DateRange): Promise<SalesDaily[]>;
  getCampaigns(): Promise<{ campaigns: Campaign[]; keywords: Keyword[] }>;
  getAdPerformance(range: DateRange): Promise<AdDaily[]>;
  applyActions(actions: ProposedAction[]): Promise<ActionLogEntry[]>;
}

export class NotConnectedError extends Error {
  constructor(marketplace: string, what: string) {
    super(`${marketplace}: live ${what} sync is not implemented yet. Remove credentials to use sample data.`);
  }
}

export function credentialsPresent(vars: string[]): boolean {
  return vars.every((v) => Boolean(process.env[v]?.trim()));
}

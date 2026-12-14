import type { MarketplaceId } from "../types";
import { AmazonConnector } from "./amazon";
import { FlipkartConnector } from "./flipkart";
import { MeeshoConnector } from "./meesho";
import type { MarketplaceConnector } from "./types";

const connectors: Record<MarketplaceId, MarketplaceConnector> = {
  amazon: new AmazonConnector(),
  flipkart: new FlipkartConnector(),
  meesho: new MeeshoConnector(),
};

export function getConnector(id: MarketplaceId): MarketplaceConnector {
  return connectors[id];
}

export function allConnectors(): MarketplaceConnector[] {
  return Object.values(connectors);
}

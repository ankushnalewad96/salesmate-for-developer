import { MARKETPLACES, type MarketplaceId } from "../types";
import { AmazonConnector } from "./amazon";
import { INDIA_MARKETPLACE_ID, type AmazonCredentials, type AmazonRegion } from "./amazon/config";
import { FlipkartConnector } from "./flipkart";
import { MeeshoConnector } from "./meesho";
import { DirectoryReportSource, EmptyReportSource } from "./report-source";
import { SampleConnector } from "./sample";
import type { MarketplaceConnector } from "./types";

type Env = Record<string, string | undefined>;

export const REQUIRED_ENV: Record<MarketplaceId, { required: string[]; optional: string[] }> = {
  amazon: {
    required: ["AMAZON_SP_CLIENT_ID", "AMAZON_SP_CLIENT_SECRET", "AMAZON_SP_REFRESH_TOKEN", "AMAZON_SELLER_ID"],
    optional: ["AMAZON_SP_REGION", "AMAZON_SP_MARKETPLACE_ID", "AMAZON_ADS_CLIENT_ID", "AMAZON_ADS_CLIENT_SECRET", "AMAZON_ADS_REFRESH_TOKEN", "AMAZON_ADS_PROFILE_ID"],
  },
  flipkart: { required: ["FLIPKART_APP_ID", "FLIPKART_APP_SECRET"], optional: ["FLIPKART_ADS_REPORT_DIR", "FLIPKART_COMMISSION_PCT", "FLIPKART_FULFILMENT_FEE"] },
  meesho: { required: ["MEESHO_REPORT_DIR"], optional: ["MEESHO_FULFILMENT_FEE"] },
};

const has = (env: Env, k: string) => Boolean(env[k]?.trim());
const num = (v: string | undefined) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);

export function amazonCredentialsFromEnv(env: Env): AmazonCredentials {
  return {
    spClientId: env.AMAZON_SP_CLIENT_ID!,
    spClientSecret: env.AMAZON_SP_CLIENT_SECRET!,
    spRefreshToken: env.AMAZON_SP_REFRESH_TOKEN!,
    sellerId: env.AMAZON_SELLER_ID!,
    region: ((env.AMAZON_SP_REGION || "eu") as AmazonRegion),
    marketplaceId: env.AMAZON_SP_MARKETPLACE_ID || INDIA_MARKETPLACE_ID,
    adsClientId: env.AMAZON_ADS_CLIENT_ID || undefined,
    adsClientSecret: env.AMAZON_ADS_CLIENT_SECRET || undefined,
    adsRefreshToken: env.AMAZON_ADS_REFRESH_TOKEN || undefined,
    adsProfileId: env.AMAZON_ADS_PROFILE_ID || undefined,
  };
}

/** Builds a live connector when the marketplace's credentials are set, otherwise a sample one. */
export function connectorFromEnv(mp: MarketplaceId, env: Env = process.env): MarketplaceConnector {
  if (!REQUIRED_ENV[mp].required.every((k) => has(env, k))) return new SampleConnector(mp);
  switch (mp) {
    case "amazon":
      return new AmazonConnector(amazonCredentialsFromEnv(env));
    case "flipkart":
      return new FlipkartConnector(
        { appId: env.FLIPKART_APP_ID!, appSecret: env.FLIPKART_APP_SECRET!, defaultCommissionPct: num(env.FLIPKART_COMMISSION_PCT), defaultFulfilmentFee: num(env.FLIPKART_FULFILMENT_FEE) },
        env.FLIPKART_ADS_REPORT_DIR ? new DirectoryReportSource(env.FLIPKART_ADS_REPORT_DIR) : new EmptyReportSource(),
      );
    case "meesho":
      return new MeeshoConnector(new DirectoryReportSource(env.MEESHO_REPORT_DIR!), { defaultFulfilmentFee: num(env.MEESHO_FULFILMENT_FEE) });
  }
}

export function missingEnv(mp: MarketplaceId, env: Env = process.env): string[] {
  return REQUIRED_ENV[mp].required.filter((k) => !has(env, k));
}

// Connectors memoise API results, so they are rebuilt every 30 minutes to pick up fresh data.
const TTL_MS = 30 * 60_000;
let cache: { at: number; connectors: Record<MarketplaceId, MarketplaceConnector> } | null = null;

function current() {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    cache = { at: Date.now(), connectors: Object.fromEntries(MARKETPLACES.map((m) => [m, connectorFromEnv(m)])) as Record<MarketplaceId, MarketplaceConnector> };
  }
  return cache.connectors;
}

export function getConnector(id: MarketplaceId): MarketplaceConnector {
  return current()[id];
}

export function allConnectors(): MarketplaceConnector[] {
  return Object.values(current());
}

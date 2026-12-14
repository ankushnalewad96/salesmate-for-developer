export type AmazonRegion = "na" | "eu" | "fe";

export interface AmazonCredentials {
  /** SP-API app (Developer Central) */
  spClientId: string;
  spClientSecret: string;
  spRefreshToken: string;
  sellerId: string;
  region: AmazonRegion;
  marketplaceId: string;
  /** Amazon Ads API app; optional, without it only sales/inventory are synced */
  adsClientId?: string;
  adsClientSecret?: string;
  adsRefreshToken?: string;
  adsProfileId?: string;
  /** Minutes east of UTC for the marketplace's calendar day (India: 330) */
  utcOffsetMinutes?: number;
}

export const SP_API_HOST: Record<AmazonRegion, string> = {
  na: "https://sellingpartnerapi-na.amazon.com",
  eu: "https://sellingpartnerapi-eu.amazon.com",
  fe: "https://sellingpartnerapi-fe.amazon.com",
};

export const ADS_API_HOST: Record<AmazonRegion, string> = {
  na: "https://advertising-api.amazon.com",
  eu: "https://advertising-api-eu.amazon.com",
  fe: "https://advertising-api-fe.amazon.com",
};

/** amazon.in by default */
export const INDIA_MARKETPLACE_ID = "A21TJRUUN4KGV";

export function hasAdsCredentials(c: AmazonCredentials): boolean {
  return Boolean(c.adsClientId && c.adsClientSecret && c.adsRefreshToken && c.adsProfileId);
}

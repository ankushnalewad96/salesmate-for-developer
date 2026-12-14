import { defaultSleep, downloadText, poll, requestJson, type HttpOptions } from "../http";
import { LwaTokenProvider } from "./lwa";
import { ADS_API_HOST, type AmazonCredentials } from "./config";

export interface SpCampaign {
  campaignId: string;
  name: string;
  state: "ENABLED" | "PAUSED" | "ARCHIVED";
  targetingType: "AUTO" | "MANUAL";
  budget: { budget: number; budgetType: string };
}
export interface SpAdGroup {
  adGroupId: string;
  campaignId: string;
  name: string;
  state: string;
  defaultBid: number;
}
export interface SpKeyword {
  keywordId: string;
  campaignId: string;
  adGroupId: string;
  keywordText: string;
  matchType: "EXACT" | "PHRASE" | "BROAD";
  state: string;
  bid?: number;
}
export interface SpProductAd {
  adId: string;
  campaignId: string;
  adGroupId: string;
  sku?: string;
  asin?: string;
  state: string;
}

export interface MultiStatus {
  success: { index: number }[];
  error: { index: number; errors: { errorType?: string; errorValue?: unknown }[] }[];
}

const MEDIA = {
  campaign: "application/vnd.spCampaign.v3+json",
  adGroup: "application/vnd.spAdGroup.v3+json",
  keyword: "application/vnd.spKeyword.v3+json",
  productAd: "application/vnd.spProductAd.v3+json",
  campaignNegative: "application/vnd.spCampaignNegativeKeyword.v3+json",
  report: "application/vnd.createasyncreportrequest.v3+json",
};

/** Columns requested from the v3 spSearchTerm report. */
export const SEARCH_TERM_COLUMNS = [
  "date",
  "campaignId",
  "adGroupId",
  "keywordId",
  "keyword",
  "matchType",
  "searchTerm",
  "impressions",
  "clicks",
  "cost",
  "sales7d",
  "purchases7d",
] as const;

export type SearchTermRow = {
  date: string;
  campaignId: string | number;
  adGroupId: string | number;
  keywordId?: string | number | null;
  keyword?: string | null;
  matchType?: string | null;
  searchTerm: string;
  impressions: number;
  clicks: number;
  cost: number;
  sales7d: number;
  purchases7d: number;
};

/** Amazon Ads API v3 client for Sponsored Products. */
export class AdsApiClient {
  private lwa: LwaTokenProvider;
  private host: string;
  constructor(
    private creds: AmazonCredentials,
    private http: HttpOptions = {},
    private pollOpts: { intervalMs?: number; timeoutMs?: number } = {},
  ) {
    this.lwa = new LwaTokenProvider(creds.adsClientId!, creds.adsClientSecret!, creds.adsRefreshToken!, http);
    this.host = ADS_API_HOST[creds.region];
  }

  private async call<T>(method: string, path: string, body: unknown, media?: string): Promise<T> {
    const token = await this.lwa.get();
    const headers: Record<string, string> = {
      authorization: `Bearer ${token}`,
      "amazon-advertising-api-clientid": this.creds.adsClientId!,
      "amazon-advertising-api-scope": this.creds.adsProfileId!,
      "content-type": media ?? "application/json",
      accept: media ?? "application/json",
    };
    return requestJson<T>(`${this.host}${path}`, { method, headers, body: body == null ? undefined : JSON.stringify(body) }, this.http);
  }

  private async listAll<T>(path: string, key: string, media: string, filter: Record<string, unknown> = {}): Promise<T[]> {
    const out: T[] = [];
    let nextToken: string | undefined;
    do {
      const r = await this.call<Record<string, unknown>>("POST", path, { maxResults: 1000, ...filter, ...(nextToken ? { nextToken } : {}) }, media);
      out.push(...((r[key] as T[]) ?? []));
      nextToken = r.nextToken as string | undefined;
    } while (nextToken);
    return out;
  }

  listCampaigns() {
    return this.listAll<SpCampaign>("/sp/campaigns/list", "campaigns", MEDIA.campaign, { stateFilter: { include: ["ENABLED", "PAUSED"] } });
  }
  listAdGroups() {
    return this.listAll<SpAdGroup>("/sp/adGroups/list", "adGroups", MEDIA.adGroup, { stateFilter: { include: ["ENABLED", "PAUSED"] } });
  }
  listKeywords() {
    return this.listAll<SpKeyword>("/sp/keywords/list", "keywords", MEDIA.keyword, { stateFilter: { include: ["ENABLED", "PAUSED"] } });
  }
  listProductAds() {
    return this.listAll<SpProductAd>("/sp/productAds/list", "productAds", MEDIA.productAd, { stateFilter: { include: ["ENABLED", "PAUSED"] } });
  }

  /** v3 async report: daily search-term rows for a window of at most 31 days. */
  async searchTermReport(startDate: string, endDate: string): Promise<SearchTermRow[]> {
    const created = await this.call<{ reportId: string }>(
      "POST",
      "/reporting/reports",
      {
        name: `search-terms ${startDate}..${endDate}`,
        startDate,
        endDate,
        configuration: {
          adProduct: "SPONSORED_PRODUCTS",
          groupBy: ["searchTerm"],
          columns: SEARCH_TERM_COLUMNS,
          reportTypeId: "spSearchTerm",
          timeUnit: "DAILY",
          format: "GZIP_JSON",
        },
      },
      MEDIA.report,
    );
    const url = await poll(
      async () => {
        const r = await this.call<{ status: string; url?: string; failureReason?: string }>("GET", `/reporting/reports/${created.reportId}`, null);
        if (r.status === "COMPLETED") return r.url ?? null;
        if (r.status === "FAILED") throw new Error(`Ads report failed: ${r.failureReason ?? "unknown"}`);
        return null;
      },
      { sleep: this.http.sleep ?? defaultSleep, ...this.pollOpts },
    );
    const text = await downloadText(url, true, this.http);
    return text ? (JSON.parse(text) as SearchTermRow[]) : [];
  }

  updateKeywords(keywords: ({ keywordId: string; bid: number } | { keywordId: string; state: "PAUSED" | "ENABLED" })[]) {
    return this.call<{ keywords: MultiStatus }>("PUT", "/sp/keywords", { keywords }, MEDIA.keyword).then((r) => r.keywords);
  }
  updateAdGroups(adGroups: { adGroupId: string; defaultBid: number }[]) {
    return this.call<{ adGroups: MultiStatus }>("PUT", "/sp/adGroups", { adGroups }, MEDIA.adGroup).then((r) => r.adGroups);
  }
  updateCampaigns(campaigns: ({ campaignId: string; budget: { budget: number; budgetType: "DAILY" } } | { campaignId: string; state: "PAUSED" | "ENABLED" })[]) {
    return this.call<{ campaigns: MultiStatus }>("PUT", "/sp/campaigns", { campaigns }, MEDIA.campaign).then((r) => r.campaigns);
  }
  createCampaignNegatives(items: { campaignId: string; keywordText: string }[]) {
    return this.call<{ campaignNegativeKeywords: MultiStatus }>(
      "POST",
      "/sp/campaignNegativeKeywords",
      { campaignNegativeKeywords: items.map((i) => ({ ...i, matchType: "NEGATIVE_EXACT", state: "ENABLED" })) },
      MEDIA.campaignNegative,
    ).then((r) => r.campaignNegativeKeywords);
  }
  createKeywords(items: { campaignId: string; adGroupId: string; keywordText: string; bid: number }[]) {
    return this.call<{ keywords: MultiStatus }>(
      "POST",
      "/sp/keywords",
      { keywords: items.map((i) => ({ ...i, matchType: "EXACT", state: "ENABLED" })) },
      MEDIA.keyword,
    ).then((r) => r.keywords);
  }
}

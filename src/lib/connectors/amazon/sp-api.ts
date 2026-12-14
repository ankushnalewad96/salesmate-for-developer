import { defaultSleep, downloadText, poll, requestJson, type HttpOptions } from "../http";
import { LwaTokenProvider } from "./lwa";
import { SP_API_HOST, type AmazonCredentials } from "./config";

export interface InventorySummary {
  asin: string;
  sellerSku: string;
  productName: string;
  totalQuantity?: number;
  inventoryDetails?: {
    fulfillableQuantity?: number;
    inboundWorkingQuantity?: number;
    inboundShippedQuantity?: number;
    inboundReceivingQuantity?: number;
  };
}

export interface FeeEstimate {
  referralFee: number;
  otherFees: number;
}

/**
 * Selling Partner API client. Since Oct 2023 SP-API needs only the LWA access
 * token (no AWS SigV4 signing).
 */
export class SpApiClient {
  private lwa: LwaTokenProvider;
  private host: string;
  constructor(
    private creds: AmazonCredentials,
    private http: HttpOptions = {},
    private pollOpts: { intervalMs?: number; timeoutMs?: number } = {},
  ) {
    this.lwa = new LwaTokenProvider(creds.spClientId, creds.spClientSecret, creds.spRefreshToken, http);
    this.host = SP_API_HOST[creds.region];
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await this.lwa.get();
    return requestJson<T>(
      `${this.host}${path}`,
      {
        method,
        headers: { "x-amz-access-token": token, "content-type": "application/json", accept: "application/json" },
        body: body == null ? undefined : JSON.stringify(body),
      },
      this.http,
    );
  }

  /** Reports API 2021-06-30: create, wait, download. Returns the raw document text. */
  async runReport(reportType: string, start: Date, end: Date, reportOptions?: Record<string, string>): Promise<string> {
    const { reportId } = await this.call<{ reportId: string }>("POST", "/reports/2021-06-30/reports", {
      reportType,
      marketplaceIds: [this.creds.marketplaceId],
      dataStartTime: start.toISOString(),
      dataEndTime: end.toISOString(),
      ...(reportOptions ? { reportOptions } : {}),
    });
    const documentId = await poll(
      async () => {
        const r = await this.call<{ processingStatus: string; reportDocumentId?: string }>("GET", `/reports/2021-06-30/reports/${reportId}`);
        if (r.processingStatus === "DONE") return r.reportDocumentId ?? null;
        if (r.processingStatus === "CANCELLED") return ""; // no data for the period
        if (r.processingStatus === "FATAL") throw new Error(`Report ${reportType} failed (FATAL)`);
        return null;
      },
      { sleep: this.http.sleep ?? defaultSleep, ...this.pollOpts },
    );
    if (!documentId) return "";
    const doc = await this.call<{ url: string; compressionAlgorithm?: string }>("GET", `/reports/2021-06-30/documents/${documentId}`);
    return downloadText(doc.url, doc.compressionAlgorithm === "GZIP", this.http);
  }

  async getInventorySummaries(): Promise<InventorySummary[]> {
    const out: InventorySummary[] = [];
    let nextToken: string | undefined;
    do {
      const q = new URLSearchParams({
        details: "true",
        granularityType: "Marketplace",
        granularityId: this.creds.marketplaceId,
        marketplaceIds: this.creds.marketplaceId,
        ...(nextToken ? { nextToken } : {}),
      });
      const r = await this.call<{ payload?: { inventorySummaries: InventorySummary[] }; pagination?: { nextToken?: string } }>("GET", `/fba/inventory/v1/summaries?${q}`);
      out.push(...(r.payload?.inventorySummaries ?? []));
      nextToken = r.pagination?.nextToken;
    } while (nextToken);
    return out;
  }

  /** Product Fees API: referral fee + fulfilment/closing fees for one SKU at a price. */
  async getFeeEstimate(sku: string, price: number, fba: boolean): Promise<FeeEstimate | null> {
    const r = await this.call<{
      payload?: { FeesEstimateResult?: { Status: string; FeesEstimate?: { FeeDetailList: { FeeType: string; FinalFee: { Amount: number } }[] } } };
    }>("POST", `/products/fees/v0/listings/${encodeURIComponent(sku)}/feesEstimate`, {
      FeesEstimateRequest: {
        MarketplaceId: this.creds.marketplaceId,
        IsAmazonFulfilled: fba,
        Identifier: `fee-${sku}`,
        PriceToEstimateFees: { ListingPrice: { CurrencyCode: "INR", Amount: price } },
      },
    });
    const list = r.payload?.FeesEstimateResult?.FeesEstimate?.FeeDetailList;
    if (!list) return null;
    let referralFee = 0,
      otherFees = 0;
    for (const f of list) {
      if (f.FeeType === "ReferralFee") referralFee += f.FinalFee.Amount;
      else otherFees += f.FinalFee.Amount;
    }
    return { referralFee, otherFees };
  }

  /** Catalog Items API: best sales rank in this marketplace. */
  async getSalesRank(asin: string): Promise<number | null> {
    const r = await this.call<{ salesRanks?: { marketplaceId: string; classificationRanks?: { rank: number }[]; displayGroupRanks?: { rank: number }[] }[] }>(
      "GET",
      `/catalog/2022-04-01/items/${asin}?marketplaceIds=${this.creds.marketplaceId}&includedData=salesRanks`,
    );
    const ranks = r.salesRanks?.find((s) => s.marketplaceId === this.creds.marketplaceId);
    const all = [...(ranks?.classificationRanks ?? []), ...(ranks?.displayGroupRanks ?? [])].map((x) => x.rank);
    return all.length ? Math.min(...all) : null;
  }
}

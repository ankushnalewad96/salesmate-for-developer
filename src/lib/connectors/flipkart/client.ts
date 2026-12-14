import { requestJson, type HttpOptions } from "../http";

export interface FlipkartCredentials {
  appId: string;
  appSecret: string;
  /** Commission used when no per-SKU fee is set (fraction of selling price) */
  defaultCommissionPct?: number;
  /** Fixed shipping + collection + fixed fee per unit */
  defaultFulfilmentFee?: number;
}

export interface FlipkartOrderItem {
  orderItemId: string;
  orderId: string;
  orderDate: string;
  status: string;
  sku: string;
  fsn?: string;
  listingId?: string;
  quantity: number;
  priceComponents?: { sellingPrice?: number; totalPrice?: number; customerPrice?: number };
}

export interface FlipkartShipment {
  shipmentId: string;
  orderItems: FlipkartOrderItem[];
}

export interface FlipkartListing {
  product_id?: string;
  price?: { mrp?: number; selling_price?: number };
  locations?: { id: string; status?: string; inventory?: number }[];
  listing_status?: string;
}

const BASE = "https://api.flipkart.net";

/** Flipkart Marketplace Seller API (OAuth client credentials, scope Seller_Api). */
export class FlipkartClient {
  private token: { value: string; expiresAt: number } | null = null;
  constructor(
    private creds: FlipkartCredentials,
    private http: HttpOptions = {},
  ) {}

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const basic = Buffer.from(`${this.creds.appId}:${this.creds.appSecret}`).toString("base64");
    const r = await requestJson<{ access_token: string; expires_in: number }>(
      `${BASE}/oauth-service/oauth/token?grant_type=client_credentials&scope=Seller_Api`,
      { headers: { authorization: `Basic ${basic}` } },
      this.http,
    );
    this.token = { value: r.access_token, expiresAt: Date.now() + r.expires_in * 1000 };
    return this.token.value;
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await this.accessToken();
    return requestJson<T>(
      `${BASE}${path}`,
      { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) },
      this.http,
    );
  }

  /** POST /sellers/v3/shipments/filter for one filter type, following nextPageUrl. */
  async searchShipments(type: "preDispatch" | "postDispatch" | "cancelled", states: string[], fromIso: string, toIso: string): Promise<FlipkartShipment[]> {
    const out: FlipkartShipment[] = [];
    let r = await this.call<{ shipments: FlipkartShipment[]; hasMore: boolean; nextPageUrl?: string }>("POST", "/sellers/v3/shipments/filter/", {
      filter: { type, states, orderDate: { from: fromIso, to: toIso } },
      pagination: { pageSize: 20 },
      sort: { field: "orderDate", order: "asc" },
    });
    out.push(...(r.shipments ?? []));
    while (r.hasMore && r.nextPageUrl) {
      r = await this.call("GET", `/sellers${r.nextPageUrl}`);
      out.push(...(r.shipments ?? []));
    }
    return out;
  }

  /** GET /sellers/listings/v3/{skus} (max 10 SKUs per call) */
  async getListings(skus: string[]): Promise<Map<string, FlipkartListing>> {
    const out = new Map<string, FlipkartListing>();
    for (let i = 0; i < skus.length; i += 10) {
      const batch = skus.slice(i, i + 10).map(encodeURIComponent).join(",");
      const r = await this.call<{ available?: Record<string, FlipkartListing> }>("GET", `/sellers/listings/v3/${batch}`);
      for (const [sku, l] of Object.entries(r.available ?? {})) out.set(sku, l);
    }
    return out;
  }
}

import { BaseConnector } from "./base";

/**
 * Flipkart adapter.
 *
 * Live mode will use the Flipkart Marketplace Seller API v3
 * (OAuth client-credentials with an app id / secret from the Seller Dashboard):
 *   orders:     POST /sellers/v3/shipments/filter   (+ GET /sellers/v3/shipments/{id})
 *   listings:   GET  /sellers/listings/v3/{skuIds}  (price, stock, FSN)
 *   inventory:  POST /sellers/listings/v3/update/inventory
 *
 * Flipkart Ads (PLA / PCA) has no generally available public API, so ad
 * performance will come from the Ads report CSV export placed in
 * FLIPKART_ADS_REPORT_DIR, and bid changes are returned as a checklist to apply
 * in the Ads console (adWrites = false).
 */
export class FlipkartConnector extends BaseConnector {
  id = "flipkart" as const;
  name = "Flipkart";
  capabilities = { sales: true, inventory: true, ads: true, adWrites: false, buyBox: true };
  requiredCredentials = ["FLIPKART_APP_ID", "FLIPKART_APP_SECRET"];
}

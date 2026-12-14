import { BaseConnector } from "./base";

/**
 * Amazon (amazon.in) adapter.
 *
 * Live mode will use two official APIs:
 *  - Selling Partner API (SP-API), EU endpoint for India, marketplace A21TJRUUN4KGV
 *      sales:      Reports API  GET_SALES_AND_TRAFFIC_REPORT (by ASIN, by date)
 *      orders:     Orders API v0 getOrders (near-real-time)
 *      inventory:  FBA Inventory API getInventorySummaries + Listings Items API
 *      fees:       Product Fees API getMyFeesEstimates
 *      buy box:    Product Pricing API getCompetitivePricing
 *  - Amazon Ads API v3
 *      reports:    POST /reporting/reports (spCampaigns, spTargeting, spSearchTerm, sbCampaigns, sdCampaigns)
 *      writes:     PUT /sp/keywords, /sp/campaigns, POST /sp/negativeKeywords, /sp/keywords
 *
 * The live* methods are intentionally left to the next iteration; until the
 * credentials below are set the adapter serves sample data.
 */
export class AmazonConnector extends BaseConnector {
  id = "amazon" as const;
  name = "Amazon";
  capabilities = { sales: true, inventory: true, ads: true, adWrites: true, buyBox: true };
  requiredCredentials = [
    "AMAZON_SP_CLIENT_ID",
    "AMAZON_SP_CLIENT_SECRET",
    "AMAZON_SP_REFRESH_TOKEN",
    "AMAZON_SELLER_ID",
    "AMAZON_ADS_CLIENT_ID",
    "AMAZON_ADS_CLIENT_SECRET",
    "AMAZON_ADS_REFRESH_TOKEN",
    "AMAZON_ADS_PROFILE_ID",
  ];
}

# Connecting your marketplaces

Enter keys on the **Stores & sync** page of your workspace; they are encrypted before being stored, and the store switches from sample to live data after the first successful sync. (For a private single-seller server you can instead set the environment variables named below with `SINGLE_TENANT=true`.)

## Amazon (amazon.in)

### 1. Selling Partner API (required): sales, orders, returns, traffic, Buy Box, inventory, fees, rank

1. In **Seller Central → Apps and Services → Develop Apps**, register as a developer (choose *private developer*, building for your own account).
2. Create an app client. Select the roles **Selling Partner Insights**, **Inventory and Order Tracking**, **Product Listing**, **Pricing** and **Amazon Fulfillment**.
3. Open the app's **LWA credentials**: copy *Client identifier* → `AMAZON_SP_CLIENT_ID` and *Client secret* → `AMAZON_SP_CLIENT_SECRET`.
4. Click **Authorize** on the app (self-authorisation) and copy the refresh token → `AMAZON_SP_REFRESH_TOKEN`.
5. Your **Merchant Token / Seller ID** (Settings → Account Info → Merchant Token) → `AMAZON_SELLER_ID`.
6. Leave `AMAZON_SP_REGION=eu` and `AMAZON_SP_MARKETPLACE_ID=A21TJRUUN4KGV` for amazon.in.

Reports used: `GET_MERCHANT_LISTINGS_ALL_DATA`, `GET_FLAT_FILE_ALL_ORDERS_DATA_BY_ORDER_DATE_GENERAL`, `GET_FBA_FULFILLMENT_CUSTOMER_RETURNS_DATA`, `GET_SALES_AND_TRAFFIC_REPORT`. APIs: FBA Inventory, Product Fees, Catalog Items.

### 2. Amazon Ads API (optional): campaigns, keywords, search terms, automated bid/budget changes

1. Apply for Amazon Ads API access at advertising.amazon.com → *API* (approval usually takes a few days).
2. Create a **Login with Amazon security profile**; its *Client ID* → `AMAZON_ADS_CLIENT_ID`, *Client Secret* → `AMAZON_ADS_CLIENT_SECRET`. Add the app's redirect URL as an allowed return URL.
3. Authorise your advertising account with scope `advertising::campaign_management` and exchange the code for a refresh token → `AMAZON_ADS_REFRESH_TOKEN`.
4. Call `GET https://advertising-api-eu.amazon.com/v2/profiles` with that token and pick the profile whose `countryCode` is `IN` → `AMAZON_ADS_PROFILE_ID`.

Covered today: Sponsored Products (campaigns, ad groups, keywords, product ads, daily search-term report, bid/budget/state updates, campaign negative keywords, new exact keywords). Sponsored Brands and Display reporting is on the roadmap.

### Amazon without API access: upload reports

If your login can't create an SP-API app (Seller Central → Apps and Services → Develop Apps isn't available), use **Stores & sync → Amazon.in → Upload Seller Central reports**. Use the same date range for every report. CSV, TXT and XLSX all work, and the report type is detected from its header row.

| Report | Where in Seller Central | What it fills |
| --- | --- | --- |
| Detail Page Sales and Traffic by Child Item | Business reports → By ASIN | Per-product sales, sessions and Buy Box % |
| Sales and Traffic (by Date) | Business reports → By Date | Daily sales, orders, sessions and refunds |
| Sponsored Products: Search term (Daily) | Advertising reports → Sponsored ads reports → Create report | Spend, ad sales, ACoS and search terms |
| Sponsored Products: Advertised product (Daily), optional | same | Ad spend per SKU |
| Sponsored Products: Campaign, optional | same | Campaign status and budget |
| All Orders, optional | Reports → Fulfilment → Sales: All Orders | Exact per-SKU daily sales (used instead of Business Reports) |
| Active Listings / Manage FBA Inventory, optional | Inventory reports; Reports → Fulfilment → Inventory | Stock, inbound units and price |

Without an order report, daily totals from "by Date" are split across products by their share in the Child Item report. Bid and budget changes from the rules are logged as "simulated", so you make them in the Ads console yourself.

### Brand Analytics: Search Query and Search Catalog Performance (Brand Registry)

These fill the **Search query (SQP)** and **Search catalog (SCP)** pages. They can be uploaded to any Amazon store, including one connected through the API.

| Report | Where in Seller Central | What it fills |
| --- | --- | --- |
| Search Query Performance (Brand view, Weekly) | Brands → Brand Analytics → Search Query Performance → Generate Download → Download Center | Search volume per query, and your share of impressions, clicks, cart adds and purchases |
| Search Catalog Performance (Weekly) | Brands → Brand Analytics → Search Catalog Performance → Generate Download | Search impressions, clicks, cart adds, purchases and sales per ASIN |

Upload one file per week (monthly and quarterly files work too). The period is read from the file's first line, and a re-upload of the same week replaces the older file. Each page compares the selected week with the week before it, when that week has also been uploaded.

## Flipkart

### Seller API (required): orders, returns, listing price and stock

1. In the **Flipkart Seller Hub**, go to **Manage Profile → Developer Access** and create a *self access* application.
2. Copy the **Application ID** → `FLIPKART_APP_ID` and **Application Secret** → `FLIPKART_APP_SECRET`.

### Flipkart Ads (optional): campaign and search-query performance

Flipkart Ads has no public API. Download the campaign or search-query report from the Flipkart Ads console as CSV and upload it on the Stores & sync page (self-hosted: or put it in `FLIPKART_ADS_REPORT_DIR`). Overlapping exports are de-duplicated. Recognised columns include *Date, Campaign ID, Campaign Name, Query/Keyword, FSN, Views, Clicks, Ad Spend, Direct/Indirect Units Sold, Direct/Indirect Revenue*. Bid changes proposed by automation rules are listed for you to apply in the Ads console.

## Meesho

Meesho has no public seller API. From the **Supplier Panel**, export:

- **Orders** (Orders → Download)
- **Inventory** (Inventory → Download)

and upload them on the Stores & sync page (self-hosted alternative: `<MEESHO_REPORT_DIR>/meesho_orders/` and `/meesho_inventory/`). Cancelled orders are skipped; RTO and returns count as returned units.

## Product costs

Marketplaces don't know your cost of goods, so live products start with a COGS of ₹0. Enter each product's landed cost in the Cost column on **Products & profit**; costs are kept across syncs.

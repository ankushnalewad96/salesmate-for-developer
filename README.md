# Seller Analytics

Sales, advertising and profit analytics for e-commerce sellers on **Amazon, Flipkart and Meesho**, with an automation engine for ad bids, budgets, search terms and inventory. The feature set is modelled on leading Amazon ad-automation tools (KPI reporting, rule-based optimisation with preview and action logs, alerts, public API) and extended to Indian marketplaces.

![Dashboard](docs/screenshots/dashboard.png)

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # KPI, rules and sample-data tests
```

No credentials are needed to try it: every marketplace runs on built-in, deterministic sample data until its API credentials are set. Copy `.env.example` to `.env.local` to connect real accounts.

## What's in the MVP

| Area | What it does |
| --- | --- |
| **Dashboard** | Total sales, orders, net profit, margin, ad spend, ad sales, ACoS, TACoS, ROAS, ad CVR, CPC, AOV, each with change vs the previous period. Organic vs ad sales chart, daily spend, per-marketplace comparison. Filter by marketplace and 7/14/30/60/90 days. |
| **Campaigns** | Campaign and keyword performance (impressions, clicks, CTR, CPC, spend, ad sales, orders, CVR, ACoS, ROAS, budget used) and an hour-by-weekday ROAS heatmap. |
| **Search terms** | Customer search-term report with "wasted spend" and "winner" flags. |
| **Products & profit** | Per-SKU profit after COGS, marketplace fees, refunds and ads; inventory days of cover, Buy Box share, best seller rank. |
| **Automation rules** | Six rule types: bid to target ACoS, pause wasted-spend keywords, harvest converting search terms, negate non-converting terms, raise budgets of capped winners, pause ads on low stock. Every rule previews its changes; apply writes to the action log (simulated in sample mode). |
| **Alerts** | Stock-out risk, low Buy Box share, sales drops and ACoS spikes vs the previous period. |
| **Connections** | Shows each marketplace's mode (sample/live), capabilities and missing credentials. |
| **API** | `GET /api/kpis`, `GET /api/rules/preview`, `POST /api/rules/apply`, `GET /api/actions` (all accept `?mp=amazon,flipkart&days=30`). |

## KPI definitions

| KPI | Formula |
| --- | --- |
| ACoS | ad spend ÷ ad sales |
| TACoS | ad spend ÷ total sales |
| ROAS | ad sales ÷ ad spend |
| CTR / CPC / ad CVR | clicks ÷ impressions / spend ÷ clicks / ad orders ÷ clicks |
| Organic sales | total sales − ad sales |
| Net profit | sales − COGS − (commission + fulfilment fee) − refunds − ad spend |
| Days of cover | units on hand ÷ average daily units sold in the period |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it fits together and how to add a marketplace.

## Marketplace credentials

| Marketplace | Data source | Env vars |
| --- | --- | --- |
| Amazon (amazon.in) | Selling Partner API (orders, sales & traffic, FBA inventory, fees, pricing) + Amazon Ads API v3 (SP/SB/SD reports, bid & budget writes) | `AMAZON_SP_CLIENT_ID`, `AMAZON_SP_CLIENT_SECRET`, `AMAZON_SP_REFRESH_TOKEN`, `AMAZON_SELLER_ID`, `AMAZON_ADS_CLIENT_ID`, `AMAZON_ADS_CLIENT_SECRET`, `AMAZON_ADS_REFRESH_TOKEN`, `AMAZON_ADS_PROFILE_ID` |
| Flipkart | Flipkart Marketplace Seller API v3 (orders/shipments, listings, inventory). Flipkart Ads has no general public API, so ad data will come from report CSV exports and bid changes are a checklist to apply in the Ads console. | `FLIPKART_APP_ID`, `FLIPKART_APP_SECRET`, `FLIPKART_ADS_REPORT_DIR` |
| Meesho | No public seller API: Supplier Panel CSV exports | `MEESHO_REPORT_DIR` |

The live API calls are stubbed (they throw until implemented); the endpoints each adapter will use are documented at the top of `src/lib/connectors/*.ts`.

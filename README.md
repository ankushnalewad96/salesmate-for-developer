# Seller Analytics

Sales, advertising and profit analytics for e-commerce sellers on **Amazon, Flipkart and Meesho**, with an automation engine for ad bids, budgets, search terms and inventory. The feature set is modelled on leading Amazon ad-automation tools (KPI reporting, rule-based optimisation with preview and action logs, alerts, public API) and extended to Indian marketplaces.

![Dashboard](docs/screenshots/dashboard.png)

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000, create an account or click "Try the demo"
npm test           # unit, connector (mocked APIs) and database tests
```

Local development needs no setup: without `DATABASE_URL` an embedded Postgres (PGlite) is created in `./.data`. New workspaces start empty (no seed data); sellers connect their marketplace accounts under **Stores & sync**. "Try the demo" on the login page opens a separate guest workspace with sample data that is deleted after a day. Deploying: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Accounts, workspaces and data isolation

- Email + password accounts (scrypt hashes, random session tokens stored only as SHA-256, httpOnly cookies). A "Try the demo" button creates a throwaway account that is removed after a day.
- A **workspace** is one seller: its stores (one per marketplace), synced data, product costs, rules and action log. Every query is scoped to the stores of the signed-in user's workspace. Agencies can create several workspaces and switch between them; owners can add teammates.
- Marketplace credentials are encrypted with AES-256-GCM (`ENCRYPTION_KEY`) and never sent back to the browser.
- A scheduled job syncs each store every few hours into Postgres (first sync 90 days, then the last 35 days) and runs rules marked **auto-apply**.

## What's in the MVP

| Area | What it does |
| --- | --- |
| **Dashboard** | Total sales, orders, net profit, margin, ad spend, ad sales, ACoS, TACoS, ROAS, ad CVR, CPC, AOV, each with change vs the previous period. Organic vs ad sales chart, daily spend, per-marketplace comparison. Filter by marketplace and 7/14/30/60/90 days. |
| **Campaigns** | Campaign and keyword performance (impressions, clicks, CTR, CPC, spend, ad sales, orders, CVR, ACoS, ROAS, budget used) and an hour-by-weekday ROAS heatmap. |
| **Search terms** | Customer search-term report with "wasted spend" and "winner" flags. |
| **Products & profit** | Per-SKU profit after COGS (editable), marketplace fees, refunds and ads; inventory days of cover, Buy Box share, best seller rank. |
| **Automation rules** | Six rule types: bid to target ACoS, pause wasted-spend keywords, harvest converting search terms, negate non-converting terms, raise budgets of capped winners, pause ads on low stock. Thresholds, lookback, marketplaces and auto-apply are editable per workspace. Every rule previews its changes; applying sends them to the marketplace and logs each result. |
| **Alerts** | Stock-out risk, low Buy Box share, sales drops and ACoS spikes vs the previous period. |
| **Stores & sync** | Connect each marketplace (encrypted credentials), upload Meesho / Flipkart Ads reports, set fee defaults, sync now, see sync errors. |
| **Workspace** | Rename, members, create another seller workspace. |
| **API** (signed-in session) | `GET /api/kpis?mp=amazon,flipkart&days=30`, `GET /api/rules/preview`, `POST /api/rules/apply`, `GET /api/actions`, `POST /api/sync`; `GET /api/health`. |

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

| Marketplace | Live data source | Required keys | Optional keys |
| --- | --- | --- | --- |
| Amazon (amazon.in) | Selling Partner API (orders, returns, traffic & Buy Box, listings, FBA inventory, fees, sales rank) + Amazon Ads API v3 (Sponsored Products campaigns, keywords, search terms, bid/budget/negative/keyword writes) | `AMAZON_SP_CLIENT_ID`, `AMAZON_SP_CLIENT_SECRET`, `AMAZON_SP_REFRESH_TOKEN`, `AMAZON_SELLER_ID` | `AMAZON_ADS_CLIENT_ID`, `AMAZON_ADS_CLIENT_SECRET`, `AMAZON_ADS_REFRESH_TOKEN`, `AMAZON_ADS_PROFILE_ID` (ads), `AMAZON_SP_REGION`, `AMAZON_SP_MARKETPLACE_ID` |
| Flipkart | Seller API v3 (orders, returns, listing price & stock); Flipkart Ads via report CSV exports | `FLIPKART_APP_ID`, `FLIPKART_APP_SECRET` | `FLIPKART_ADS_REPORT_DIR`, `FLIPKART_COMMISSION_PCT`, `FLIPKART_FULFILMENT_FEE` |
| Meesho | Supplier Panel order and inventory CSV exports | `MEESHO_REPORT_DIR` | `MEESHO_FULFILMENT_FEE` |

Sellers enter these on the **Stores & sync** page (the env var names apply to single-tenant self-hosting). How to get each key: [docs/CONNECTING.md](docs/CONNECTING.md).

# Architecture

```
            ┌──────────────── Next.js app (src/app) ────────────────┐
  Browser → │ pages: dashboard, campaigns, search terms, products,  │
            │        automation, alerts, connections                │
            │ api:   /api/kpis  /api/rules/*  /api/actions          │
            └───────────────┬───────────────────────────────────────┘
                            │ loadDataset(range, marketplaces)
            ┌───────────────▼───────────────┐
            │ Domain (src/lib)              │
            │  kpi.ts     KPI formulas      │
            │  rules.ts   automation engine │
            │  alerts.ts  monitors          │
            │  action-log.ts                │
            └───────────────┬───────────────┘
                            │ MarketplaceConnector interface
        ┌───────────────────┼────────────────────┐
   AmazonConnector   FlipkartConnector    MeeshoConnector
   SP-API + Ads API  Seller API v3 + CSV  CSV import
        └──────── sample-data.ts when no credentials ────────┘
```

## Data model (`src/lib/types.ts`)

All marketplaces are normalised into the same shapes:

- `Product`: SKU, listing id (ASIN / FSN / catalog id), price, COGS, fee structure, stock, Buy Box share, rank
- `SalesDaily`: orders, units, revenue, returns, sessions per SKU per day
- `Campaign`, `Keyword`: ad structure with budgets, bids, match types
- `AdDaily`: one search-term-report row per day (search term → keyword → campaign → SKU); campaign and keyword metrics are roll-ups of these rows
- `ProposedAction` / `ActionLogEntry`: rule output and its applied result

## Connectors

`MarketplaceConnector` (`src/lib/connectors/types.ts`) is the only way the app reads or writes marketplace data. `BaseConnector` returns sample data while credentials are missing and calls the adapter's `live*` methods once they're present. To add a marketplace (Myntra, Ajio, JioMart, Shopify, …): add its id to `MarketplaceId`, write an adapter extending `BaseConnector`, and register it in `registry.ts`.

## Automation

Rules are pure functions `(rule, dataset) → ProposedAction[]`, so the preview is exactly what will be applied. `POST /api/rules/apply` re-evaluates the rule on the server (it never trusts an action list from the browser), sends the actions to each marketplace's connector, and appends the results to the action log. Connectors without a write API (Flipkart Ads, sample mode) return `simulated` entries.

## Next steps

1. Implement the Amazon SP-API and Ads API `live*` methods (LWA token refresh, async report polling, rate limiting).
2. Persist data in Postgres: nightly sync jobs write the normalised tables above; pages read from the database instead of calling connectors per request. Move the action log and rule definitions there too, and make rules editable in the UI.
3. Scheduled rule runs (hourly bids, dayparting from Amazon Marketing Stream hourly data) and alert notifications (email/WhatsApp/Slack).
4. Flipkart Ads and Meesho CSV importers.
5. Auth and multi-account workspaces for agencies; white-label reports.
6. A natural-language assistant over the same KPI layer, and an MCP server exposing the API.

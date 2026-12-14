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
   AmazonConnector   FlipkartConnector    MeeshoConnector    SampleConnector
   SP-API + Ads API  Seller API v3 +      report CSVs        (no credentials)
   (amazon/)         Ads CSVs (flipkart/) (meesho/)
```

## Data model (`src/lib/types.ts`)

All marketplaces are normalised into the same shapes:

- `Product`: SKU, listing id (ASIN / FSN / catalog id), price, COGS, fee structure, stock, Buy Box share, rank
- `SalesDaily`: orders, units, revenue, returns, sessions per SKU per day
- `Campaign`, `Keyword`: ad structure with budgets, bids, match types
- `AdDaily`: one search-term-report row per day (search term → keyword → campaign → SKU); campaign and keyword metrics are roll-ups of these rows
- `ProposedAction` / `ActionLogEntry`: rule output and its applied result

## Connectors

`MarketplaceConnector` (`src/lib/connectors/types.ts`) is the only way the app reads or writes marketplace data. `registry.ts` builds a live connector when a marketplace's required keys are present and a `SampleConnector` otherwise.

Shared pieces: `http.ts` (retries with backoff on 429/5xx, Retry-After, report polling, gzip downloads; `fetch` is injectable for tests), `csv.ts` (CSV/TSV parsing, header aliases, Indian date formats, IST day conversion), `chunk.ts` (API range limits, bounded concurrency), `report-source.ts` (where uploaded CSV exports come from).

- **Amazon** (`amazon/`): LWA token refresh; Reports API create → poll → download; FBA Inventory, Product Fees and Catalog Items APIs; Ads API v3 list endpoints, async `spSearchTerm` report, and multi-status writes mapped back to each action.
- **Flipkart** (`flipkart/`): OAuth client credentials; `shipments/filter` paged week by week (5,000-record cap per search); Listing API v3 for price and stock; Ads from CSV exports.
- **Meesho** (`meesho/`): Supplier Panel order and inventory CSV exports. To add a marketplace (Myntra, Ajio, JioMart, Shopify, …): add its id to `MarketplaceId`, write an adapter extending `BaseConnector`, and register it in `registry.ts`.

## Automation

Rules are pure functions `(rule, dataset) → ProposedAction[]`, so the preview is exactly what will be applied. `POST /api/rules/apply` re-evaluates the rule on the server (it never trusts an action list from the browser), sends the actions to each marketplace's connector, and appends the results to the action log. Connectors without a write API (Flipkart Ads, sample mode) return `simulated` entries.

## Persistence, accounts and sync (`src/lib/db`, `src/lib/services`)

- `db/schema.ts` (Drizzle ORM, migrations in `drizzle/`): users, sessions, workspaces, memberships, stores (encrypted credentials), products, product_costs, sales_daily, campaigns, keywords, ad_daily, report_files, rules, action_log, sync_runs. All marketplace data is keyed by `store_id`; stores belong to one workspace.
- `services/accounts.ts`: sign-up, sign-in (scrypt, per-email throttling), sessions, memberships, demo guests.
- `services/stores.ts`: credentials (AES-256-GCM), report uploads, and `connectorForStore()` which picks the sample/live/env connector.
- `services/sync.ts`: pulls a range from the connector and replaces the stored rows for that range in one transaction; records `sync_runs`.
- `services/dataset.ts`: builds the same `Dataset` the KPI/rule/alert code already uses, from the workspace's stores only.
- `services/automation.ts`: preview/apply rules per workspace, mirror accepted changes locally, log every result.
- `services/scheduler.ts`: the cron tick.

`src/proxy.ts` redirects requests without a session cookie to /login; server components verify the session with `requireContext()`.

## Next steps

1. Sponsored Brands / Display reporting for Amazon; Flipkart Ads API if Flipkart opens one.
2. Alert notifications (email/WhatsApp/Slack) and dayparting from hourly Amazon Marketing Stream data.
3. API tokens for the JSON API, password reset email, and roles beyond owner/member.
4. A natural-language assistant over the same KPI layer, and an MCP server exposing the API.

import { sql } from "drizzle-orm";
import { type AnyPgColumn, boolean, doublePrecision, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// ---------- accounts ----------

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull().default(""),
  passwordHash: text("password_hash").notNull(),
  createdAt: createdAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    /** sha256 of the cookie token; the token itself is never stored */
    id: text("id").primaryKey(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Set when a platform super admin opened this session to view the app as the user (support) */
    impersonatorId: uuid("impersonator_id").references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/** A seller (or an agency's client). All marketplace data belongs to exactly one workspace. */
export const workspaces = pgTable("workspaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** The billing owner: the user whose subscription covers this workspace (an agency owns its client workspaces). */
  ownerId: uuid("owner_id").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

export const memberships = pgTable(
  "memberships",
  {
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /**
     * owner: billing and deleting the workspace, plus everything admin can do.
     * admin: team, clients, stores and settings. member ("Manager"): uploads, syncs, rules, boards.
     * viewer ("Analyst"): read-only. client: the brand's own read-only login (reports only).
     */
    role: text("role", { enum: ["owner", "admin", "member", "viewer", "client"] }).notNull().default("member"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] }), index("memberships_user_idx").on(t.userId)],
);

/** One marketplace account connected to a workspace (at most one per marketplace). */
export const stores = pgTable(
  "stores",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    marketplace: text("marketplace", { enum: ["amazon", "flipkart", "meesho"] }).notNull(),
    name: text("name").notNull(),
    /** none = not connected (no data); live = credentials/uploads below; env = server env vars (single-tenant only); sample = demo data (demo accounts only) */
    source: text("source", { enum: ["none", "sample", "live", "env"] }).notNull().default("none"),
    /** AES-256-GCM encrypted JSON credentials */
    credentialsEnc: text("credentials_enc"),
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastSyncStatus: text("last_sync_status"),
    lastSyncError: text("last_sync_error"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("stores_workspace_marketplace_uq").on(t.workspaceId, t.marketplace)],
);

// ---------- synced marketplace data (all keyed by store) ----------

const storeRef = () => uuid("store_id").notNull().references(() => stores.id, { onDelete: "cascade" });

export const products = pgTable(
  "products",
  {
    storeId: storeRef(),
    sku: text("sku").notNull(),
    listingId: text("listing_id").notNull().default(""),
    title: text("title").notNull().default(""),
    category: text("category").notNull().default(""),
    price: doublePrecision("price").notNull().default(0),
    referralFeePct: doublePrecision("referral_fee_pct").notNull().default(0),
    fulfilmentFee: doublePrecision("fulfilment_fee").notNull().default(0),
    stock: integer("stock").notNull().default(0),
    inboundStock: integer("inbound_stock").notNull().default(0),
    buyBoxPct: doublePrecision("buy_box_pct"),
    rank: integer("rank"),
    /** COGS reported by the source (sample data only); user-entered costs live in product_costs */
    sourceCogs: doublePrecision("source_cogs").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.sku] })],
);

/** Per-SKU landed cost entered by the seller; kept across syncs. */
export const productCosts = pgTable(
  "product_costs",
  {
    storeId: storeRef(),
    sku: text("sku").notNull(),
    cogs: doublePrecision("cogs").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.sku] })],
);

export const salesDaily = pgTable(
  "sales_daily",
  {
    storeId: storeRef(),
    date: text("date").notNull(),
    sku: text("sku").notNull(),
    orders: integer("orders").notNull().default(0),
    units: integer("units").notNull().default(0),
    revenue: doublePrecision("revenue").notNull().default(0),
    returns: integer("returns").notNull().default(0),
    sessions: integer("sessions").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.date, t.sku] })],
);

export const campaigns = pgTable(
  "campaigns",
  {
    storeId: storeRef(),
    id: text("id").notNull(),
    name: text("name").notNull(),
    type: text("type").notNull(),
    state: text("state").notNull(),
    dailyBudget: doublePrecision("daily_budget").notNull().default(0),
    targetAcos: doublePrecision("target_acos").notNull().default(0.25),
    skus: jsonb("skus").$type<string[]>().notNull().default([]),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.id] })],
);

export const keywords = pgTable(
  "keywords",
  {
    storeId: storeRef(),
    id: text("id").notNull(),
    campaignId: text("campaign_id").notNull(),
    adGroupId: text("ad_group_id"),
    text: text("text").notNull(),
    matchType: text("match_type").notNull(),
    bid: doublePrecision("bid").notNull().default(0),
    state: text("state").notNull(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.id] })],
);

export const adDaily = pgTable(
  "ad_daily",
  {
    storeId: storeRef(),
    date: text("date").notNull(),
    campaignId: text("campaign_id").notNull(),
    keywordId: text("keyword_id").notNull(),
    searchTerm: text("search_term").notNull(),
    sku: text("sku").notNull().default(""),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    spend: doublePrecision("spend").notNull().default(0),
    adSales: doublePrecision("ad_sales").notNull().default(0),
    adOrders: integer("ad_orders").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.date, t.campaignId, t.keywordId, t.searchTerm, t.sku] })],
);

/** Uploaded report exports (Meesho orders/inventory, Flipkart Ads). */
export const reportFiles = pgTable(
  "report_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: storeRef(),
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    content: text("content").notNull(),
    /** e.g. the period a totals-only report covers: { from, to } */
    meta: jsonb("meta").$type<{ from?: string; to?: string; scope?: string }>().notNull().default({}),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("report_files_store_kind_idx").on(t.storeId, t.kind)],
);

// ---------- automation ----------

export const rules = pgTable(
  "rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    /** Apply automatically after each scheduled sync */
    autoApply: boolean("auto_apply").notNull().default(false),
    marketplaces: jsonb("marketplaces").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    params: jsonb("params").$type<Record<string, number>>().notNull().default({}),
    lookbackDays: integer("lookback_days").notNull().default(30),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("rules_workspace_idx").on(t.workspaceId)],
);

export const actionLog = pgTable(
  "action_log",
  {
    id: serial("id").primaryKey(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    ruleId: text("rule_id").notNull(),
    ruleName: text("rule_name").notNull().default(""),
    marketplace: text("marketplace").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    entityName: text("entity_name").notNull(),
    action: text("action").notNull(),
    fromValue: text("from_value"),
    toValue: text("to_value"),
    reason: text("reason").notNull().default(""),
    status: text("status").notNull(),
    message: text("message"),
    trigger: text("trigger", { enum: ["manual", "scheduled"] }).notNull().default("manual"),
    appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("action_log_workspace_idx").on(t.workspaceId, t.appliedAt)],
);

export const syncRuns = pgTable(
  "sync_runs",
  {
    id: serial("id").primaryKey(),
    storeId: storeRef(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    status: text("status", { enum: ["running", "ok", "error"] }).notNull().default("running"),
    rangeFrom: text("range_from").notNull(),
    rangeTo: text("range_to").notNull(),
    counts: jsonb("counts").$type<Record<string, number>>(),
    error: text("error"),
  },
  (t) => [index("sync_runs_store_idx").on(t.storeId, t.startedAt)],
);

// ---------- billing & team ----------

/** One subscription per billing owner (a seller, or an agency covering its client workspaces). */
export const subscriptions = pgTable("subscriptions", {
  ownerId: uuid("owner_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  plan: text("plan", { enum: ["trial", "free", "starter", "growth", "agency"] }).notNull().default("trial"),
  status: text("status", { enum: ["trialing", "active", "past_due", "cancelled", "expired"] }).notNull().default("trialing"),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  /** Plan chosen at checkout, applied when the payment provider confirms */
  pendingPlan: text("pending_plan"),
  provider: text("provider"),
  providerSubscriptionId: text("provider_subscription_id").unique(),
  /** Set by a platform super admin: the account and all its workspaces are locked */
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  suspendedReason: text("suspended_reason"),
  /** Agency white-label: shown instead of the product name to everyone in the owner's workspaces */
  branding: jsonb("branding").$type<Branding>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: createdAt(),
});

/** Invitations for people who don't have an account yet; accepted automatically when they sign up with that email. */
export const invites = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role", { enum: ["admin", "member", "viewer", "client"] }).notNull().default("member"),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("invites_workspace_email_uq").on(t.workspaceId, t.email), index("invites_email_idx").on(t.email)],
);

/** Small key/value store for server-side state such as payment-provider plan ids. */
export const appConfig = pgTable("app_config", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Seller-defined labels on campaigns and products ("Diwali", "Hero SKUs", "Brand A"), used to filter every report. */
export const tags = pgTable(
  "tags",
  {
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    entityType: text("entity_type", { enum: ["campaign", "product"] }).notNull(),
    /** campaign id or product SKU */
    entityKey: text("entity_key").notNull(),
    tag: text("tag").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.entityType, t.entityKey, t.tag] })],
);

// ---------- AI assistant and Smart Boards ----------

/** Questions asked to the AI assistant and its answers (history, and the monthly quota count). */
export const aiMessages = pgTable(
  "ai_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** The account owner billed for it, for the monthly quota */
    ownerId: uuid("owner_id"),
    question: text("question").notNull(),
    answer: text("answer").notNull().default(""),
    /** e.g. "2026-11-30..2026-12-13 amazon,flipkart" */
    scope: text("scope").notNull().default(""),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("ai_messages_workspace_idx").on(t.workspaceId, t.createdAt), index("ai_messages_owner_idx").on(t.ownerId, t.createdAt)],
);

export interface BoardWidget {
  id: string;
  type: "tile" | "trend" | "table";
  /** retail or ad metric key */
  metric: string;
  /** table widgets: campaigns | search-terms | products | inventory | sqp */
  source?: string;
  title?: string;
  /** null = use the board's own filters */
  marketplaces?: string[] | null;
}

/** Smart Boards: a seller's own dashboards built from widgets. */
export const boards = pgTable(
  "boards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    widgets: jsonb("widgets").$type<BoardWidget[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("boards_workspace_idx").on(t.workspaceId)],
);

export interface Branding {
  name?: string;
  logoUrl?: string;
  /** Accent colour, #rrggbb */
  color?: string;
  supportEmail?: string;
}

// ---------- developer API, saved views, scheduled reports ----------

/** Keys for the public REST API (/api/v1) and the MCP endpoint. Only a SHA-256 hash is stored. */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** First characters of the key, shown so people can tell keys apart */
    prefix: text("prefix").notNull(),
    hash: text("hash").notNull().unique(),
    scope: text("scope", { enum: ["read", "write"] }).notNull().default("read"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("api_keys_workspace_idx").on(t.workspaceId)],
);

/** A person's saved filter presets ("Amazon, last 7 days, tag Diwali") for any report page. */
export const savedViews = pgTable(
  "saved_views",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    path: text("path").notNull(),
    query: text("query").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [index("saved_views_ws_user_idx").on(t.workspaceId, t.userId, t.path)],
);

/** Weekly or monthly performance report emailed to a list of people. */
export const reportSchedules = pgTable(
  "report_schedules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    frequency: text("frequency", { enum: ["weekly", "monthly"] }).notNull().default("weekly"),
    recipients: jsonb("recipients").$type<string[]>().notNull().default([]),
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("report_schedules_ws_idx").on(t.workspaceId)],
);

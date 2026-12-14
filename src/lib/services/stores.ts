import { assertWithinLimit } from "./billing";
import { and, asc, desc, eq } from "drizzle-orm";
import { AmazonConnector } from "../connectors/amazon";
import { INDIA_MARKETPLACE_ID, type AmazonCredentials } from "../connectors/amazon/config";
import { FlipkartConnector } from "../connectors/flipkart";
import type { FlipkartCredentials } from "../connectors/flipkart/client";
import { periodFromReportingDate, stripPreamble } from "../connectors/amazon/brand-analytics";
import { AMAZON_REPORT_KINDS, AmazonReportsConnector, detectAmazonReport, type ReportMeta } from "../connectors/amazon/reports";
import { MeeshoConnector } from "../connectors/meesho";
import { connectorFromEnv, missingEnv } from "../connectors/registry";
import type { ReportFile, ReportSource } from "../connectors/report-source";
import { SampleConnector } from "../connectors/sample";
import type { MarketplaceConnector } from "../connectors/types";
import { decryptJson, encryptJson } from "../crypto";
import type { DB } from "../db";
import { adDaily, campaigns, keywords, productCosts, products, reportFiles, salesDaily, stores } from "../db/schema";
import type { MarketplaceId } from "../types";

export type Store = typeof stores.$inferSelect;

export interface StoreCredentials {
  amazon: AmazonCredentials;
  flipkart: FlipkartCredentials;
  meesho: Record<string, never>;
}

/** Fields shown on the connect form, in order. Secrets are never sent back to the browser. */
export const CREDENTIAL_FIELDS: Record<MarketplaceId, { key: string; label: string; secret?: boolean; optional?: boolean; placeholder?: string }[]> = {
  amazon: [
    { key: "spClientId", label: "SP-API LWA client ID" },
    { key: "spClientSecret", label: "SP-API LWA client secret", secret: true },
    { key: "spRefreshToken", label: "SP-API refresh token", secret: true },
    { key: "sellerId", label: "Seller ID (merchant token)" },
    { key: "marketplaceId", label: "Marketplace ID", optional: true, placeholder: INDIA_MARKETPLACE_ID },
    { key: "adsClientId", label: "Ads API client ID", optional: true },
    { key: "adsClientSecret", label: "Ads API client secret", secret: true, optional: true },
    { key: "adsRefreshToken", label: "Ads API refresh token", secret: true, optional: true },
    { key: "adsProfileId", label: "Ads profile ID (India)", optional: true },
  ],
  flipkart: [
    { key: "appId", label: "Seller API application ID" },
    { key: "appSecret", label: "Seller API application secret", secret: true },
  ],
  meesho: [],
};

export async function listStores(db: DB, workspaceId: string): Promise<Store[]> {
  return db.select().from(stores).where(eq(stores.workspaceId, workspaceId)).orderBy(asc(stores.marketplace));
}

export async function getStore(db: DB, workspaceId: string, storeId: string): Promise<Store> {
  const [s] = await db.select().from(stores).where(and(eq(stores.id, storeId), eq(stores.workspaceId, workspaceId)));
  if (!s) throw new Error("Store not found");
  return s;
}

/** Saves credentials (encrypted) and switches the store to live data. Empty secret fields keep their saved value. */
export async function saveCredentials(db: DB, workspaceId: string, storeId: string, input: Record<string, string>) {
  const store = await getStore(db, workspaceId, storeId);
  if (store.source !== "live" && store.source !== "env") await assertWithinLimit(db, { workspaceId }, "stores");
  const fields = CREDENTIAL_FIELDS[store.marketplace];
  const previous = store.credentialsEnc ? decryptJson<Record<string, string>>(store.credentialsEnc) : {};
  const merged: Record<string, string> = {};
  for (const f of fields) {
    const v = (input[f.key] ?? "").trim() || (f.secret ? previous[f.key] ?? "" : "");
    if (!v && !f.optional) throw new Error(`${f.label} is required`);
    if (v) merged[f.key] = v;
  }
  if (store.marketplace === "amazon") {
    merged.region = "eu";
    merged.marketplaceId ||= INDIA_MARKETPLACE_ID;
    const ads = ["adsClientId", "adsClientSecret", "adsRefreshToken", "adsProfileId"].filter((k) => merged[k]);
    if (ads.length && ads.length < 4) throw new Error("Fill in all four Ads API fields, or none of them");
  }
  await db
    .update(stores)
    .set({ source: "live", credentialsEnc: fields.length ? encryptJson(merged) : null, lastSyncAt: null, lastSyncStatus: null, lastSyncError: null })
    .where(eq(stores.id, store.id));
}

/** Removes credentials, uploaded reports and all synced data for the store. */
export async function disconnectStore(db: DB, workspaceId: string, storeId: string) {
  const store = await getStore(db, workspaceId, storeId);
  await db.transaction(async (tx) => {
    for (const t of [adDaily, salesDaily, keywords, campaigns, products, productCosts, reportFiles]) await tx.delete(t).where(eq(t.storeId, store.id));
    await tx.update(stores).set({ source: "none", credentialsEnc: null, lastSyncAt: null, lastSyncStatus: null, lastSyncError: null }).where(eq(stores.id, store.id));
  });
}

export async function updateStoreSettings(db: DB, workspaceId: string, storeId: string, settings: Record<string, number>) {
  const store = await getStore(db, workspaceId, storeId);
  await db.update(stores).set({ settings: { ...store.settings, ...settings } }).where(eq(stores.id, store.id));
}

const REPORT_KINDS: Record<MarketplaceId, string[]> = {
  amazon: Object.keys(AMAZON_REPORT_KINDS),
  flipkart: ["flipkart_ads"],
  meesho: ["meesho_orders", "meesho_inventory"],
};

/** Brand Analytics reports feed the Search Query / Search Catalog pages only, never the synced dataset. */
export const BRAND_ANALYTICS = new Set(["amazon_sqp", "amazon_scp"]);

/**
 * Stores an uploaded report. kind "auto" detects Amazon reports from their header row.
 * Returns the kind that was stored. Uploading switches a report-based store to live.
 */
export async function addReportFile(db: DB, workspaceId: string, storeId: string, kind: string, name: string, content: string, meta: ReportMeta = {}): Promise<string> {
  const store = await getStore(db, workspaceId, storeId);
  if (store.marketplace === "amazon") {
    const detected = detectAmazonReport(content);
    if (kind === "auto") {
      if (!detected) throw new Error(`${name}: couldn't tell which Amazon report this is. Pick the report type from the list.`);
      kind = detected;
    }
    if (BRAND_ANALYTICS.has(kind)) {
      // Brand Analytics files describe one week/month: keep that period, drop the preamble line.
      const stripped = stripPreamble(content);
      content = stripped.content;
      // The file's own week/month wins over dates typed in the form (those are for the Child Item report).
      const fromFile = stripped.meta.from ? stripped.meta : { ...periodFromReportingDate(content, stripped.meta.period), scope: stripped.meta.scope };
      meta = fromFile.from ? { from: fromFile.from, to: fromFile.to, scope: fromFile.scope } : { from: meta.from, to: meta.to, scope: fromFile.scope };
      if (!meta.from || !meta.to) throw new Error(`${name}: couldn't find which week or month this report covers. Enter the period dates and upload again.`);
    } else if (store.credentialsEnc) throw new Error("This Amazon store syncs through the API. Disconnect it first to use report uploads instead.");
  }
  if (!REPORT_KINDS[store.marketplace].includes(kind)) throw new Error("This report type isn't used for this marketplace");
  if (content.length > 20 * 1024 * 1024) throw new Error("File is larger than 20 MB");
  if (!content.trim()) throw new Error(`${name} is empty`);
  const insightsOnly = BRAND_ANALYTICS.has(kind) && (store.credentialsEnc || store.source === "sample");
  if (store.marketplace !== "flipkart" && store.source !== "live" && !insightsOnly) await assertWithinLimit(db, { workspaceId }, "stores");
  await db.insert(reportFiles).values({ storeId: store.id, kind, name, content, meta });
  if (store.marketplace !== "flipkart" && store.source !== "live" && !insightsOnly) {
    await db.update(stores).set({ source: "live", lastSyncAt: null, lastSyncStatus: null, lastSyncError: null }).where(eq(stores.id, store.id));
  }
  return kind;
}

/** True when the store's data comes from uploaded reports rather than an API. */
export const usesReportUploads = (store: Store) => store.source === "live" && (store.marketplace === "meesho" || (store.marketplace === "amazon" && !store.credentialsEnc));

export async function listReportFiles(db: DB, storeId: string) {
  return db
    .select({ id: reportFiles.id, kind: reportFiles.kind, name: reportFiles.name, uploadedAt: reportFiles.uploadedAt })
    .from(reportFiles)
    .where(eq(reportFiles.storeId, storeId))
    .orderBy(desc(reportFiles.uploadedAt));
}

export async function deleteReportFile(db: DB, workspaceId: string, storeId: string, fileId: string) {
  await getStore(db, workspaceId, storeId);
  await db.delete(reportFiles).where(and(eq(reportFiles.id, fileId), eq(reportFiles.storeId, storeId)));
}

class DbReportSource implements ReportSource {
  constructor(
    private db: DB,
    private storeId: string,
  ) {}
  async list(kind: string): Promise<ReportFile[]> {
    const rows = await this.db
      .select()
      .from(reportFiles)
      .where(and(eq(reportFiles.storeId, this.storeId), eq(reportFiles.kind, kind)))
      .orderBy(asc(reportFiles.uploadedAt));
    return rows.map((r) => ({ name: r.name, kind: r.kind, content: r.content }));
  }
  async listWithMeta(kind: string) {
    const rows = await this.db
      .select()
      .from(reportFiles)
      .where(and(eq(reportFiles.storeId, this.storeId), eq(reportFiles.kind, kind)))
      .orderBy(asc(reportFiles.uploadedAt));
    return rows.map((r) => ({ name: r.name, kind: r.kind, content: r.content, meta: r.meta }));
  }
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

export function connectorForStore(db: DB, store: Store): MarketplaceConnector {
  if (store.source === "none") throw new Error(`${store.name} is not connected`);
  if (store.source === "sample") return new SampleConnector(store.marketplace);
  if (store.source === "env") {
    if (process.env.SINGLE_TENANT !== "true") throw new Error("Environment credentials are only allowed when SINGLE_TENANT=true");
    const missing = missingEnv(store.marketplace);
    if (missing.length) throw new Error(`Missing environment variables: ${missing.join(", ")}`);
    return connectorFromEnv(store.marketplace);
  }
  const creds = store.credentialsEnc ? decryptJson<Record<string, string>>(store.credentialsEnc) : {};
  const reports = new DbReportSource(db, store.id);
  switch (store.marketplace) {
    case "amazon":
      if (!store.credentialsEnc) return new AmazonReportsConnector(reports, { referralFeePct: num(store.settings.commissionPct), fulfilmentFee: num(store.settings.fulfilmentFee) });
      return new AmazonConnector(creds as unknown as AmazonCredentials);
    case "flipkart":
      return new FlipkartConnector(
        { ...(creds as unknown as FlipkartCredentials), defaultCommissionPct: num(store.settings.commissionPct), defaultFulfilmentFee: num(store.settings.fulfilmentFee) },
        reports,
      );
    case "meesho":
      return new MeeshoConnector(reports, { defaultFulfilmentFee: num(store.settings.fulfilmentFee) });
  }
}

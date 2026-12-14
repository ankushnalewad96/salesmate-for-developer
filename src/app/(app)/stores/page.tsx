import { deleteReportAction, disconnectAction, saveCredentialsAction, saveStoreSettingsAction, syncNowAction, uploadReportAction } from "@/app/actions/workspace";
import { ActionForm } from "@/components/ActionForm";
import { requireContext } from "@/lib/auth/session";
import { REQUIRED_ENV } from "@/lib/connectors/registry";
import { decryptJson } from "@/lib/crypto";
import { AMAZON_REPORT_KINDS } from "@/lib/connectors/amazon/reports";
import { CREDENTIAL_FIELDS, listReportFiles, listStores } from "@/lib/services/stores";

const KIND_LABEL: Record<string, string> = { ...AMAZON_REPORT_KINDS, flipkart_ads: "Flipkart Ads report", meesho_orders: "Meesho orders", meesho_inventory: "Meesho inventory" };

/** Where each Amazon report lives in Seller Central / the Ads console, in the order sellers should grab them. */
const AMAZON_GUIDE: { title: string; where: string; gives: string; required?: boolean }[] = [
  {
    title: "Business Report: Detail Page Sales and Traffic by Child Item",
    where: "Seller Central → Business reports → By ASIN → Detail Page Sales and Traffic by Child Item. Pick the date range (e.g. last 30 days) → Download (.csv).",
    gives: "Sales, units, sessions and Buy Box % for each product.",
    required: true,
  },
  {
    title: "Business Report: Sales and Traffic by Date",
    where: "Seller Central → Business reports → By Date → Sales and Traffic. Same date range, view by Day → Download (.csv).",
    gives: "Daily sales, orders, sessions and refunds for the trend charts.",
    required: true,
  },
  {
    title: "Sponsored Products: Search term report",
    where: "Advertising reports (Ads console → Measurement & reporting → Sponsored ads reports) → Create report → Sponsored Products → Search term, Time unit: Daily, same date range → Run → Download (.xlsx or .csv).",
    gives: "Ad spend, ad sales, ACoS and what shoppers searched. Powers Campaigns, Search terms and the bid rules.",
    required: true,
  },
  {
    title: "Sponsored Products: Advertised product report",
    where: "Same place → Report type: Advertised product, Time unit: Daily.",
    gives: "Which product each ad group advertises, so ad spend shows per product.",
  },
  {
    title: "Sponsored Products: Campaign report",
    where: "Same place → Report type: Campaign, Time unit: Daily.",
    gives: "Campaign status and budgets.",
  },
  {
    title: "All Orders report",
    where: "Seller Central → Reports → Fulfilment → Sales: All Orders → Order date, same range → Request download (.txt).",
    gives: "Exact sales per product per day (more precise than Business Reports).",
  },
  {
    title: "Inventory",
    where: "Inventory reports → Active Listings Report (.txt), and for FBA: Reports → Fulfilment → Inventory: Manage FBA Inventory.",
    gives: "Stock, inbound units and prices, for days-of-cover and stock alerts.",
  },
  {
    title: "Brand Analytics: Search Query Performance (Brand Registry only)",
    where: "Seller Central → Brands → Brand Analytics → Search Query Performance → Brand view, Reporting range: Weekly → Generate Download → Download Center (.csv). One file per week.",
    gives: "Your share of impressions, clicks, cart adds and purchases for every search query, against the whole market.",
  },
  {
    title: "Brand Analytics: Search Catalog Performance (Brand Registry only)",
    where: "Seller Central → Brands → Brand Analytics → Search Catalog Performance → Weekly → Generate Download (.csv).",
    gives: "Search impressions, clicks, cart adds, purchases and sales for each of your ASINs.",
  },
];

const REPORT_KINDS = {
  amazon: [["auto", "Detect automatically"], ...Object.entries(AMAZON_REPORT_KINDS)] as [string, string][],
  flipkart: [["flipkart_ads", "Flipkart Ads report (campaign or search-query CSV)"]],
  meesho: [
    ["meesho_orders", "Orders export"],
    ["meesho_inventory", "Inventory export"],
  ],
} as const;

const SOURCE_LABEL = { none: "Not connected", sample: "Sample data (demo)", live: "Connected", env: "Connected (server environment)" } as const;

export default async function Stores() {
  const { db, workspace } = await requireContext();
  const stores = await listStores(db, workspace.id);
  const files = await Promise.all(stores.map((s) => listReportFiles(db, s.id)));

  return (
    <>
      <h1>Stores & sync</h1>
      <p className="sub">
        Connect each marketplace account. Data syncs automatically every few hours (the last 35 days are refreshed each time, the first sync pulls 90 days).
        Credentials are encrypted before they are stored. How to get each key: see docs/CONNECTING.md in the repository.
      </p>
      {stores.map((s, i) => {
        const saved = s.credentialsEnc && s.source === "live" ? decryptJson<Record<string, string>>(s.credentialsEnc) : {};
        const fields = CREDENTIAL_FIELDS[s.marketplace];
        const amazonUploads = s.marketplace === "amazon" && !s.credentialsEnc;
        const apiAmazon = s.marketplace === "amazon" && !!s.credentialsEnc;
        const status = s.lastSyncStatus === "error" ? "critical" : s.source === "live" || s.source === "env" ? "good" : "warning";
        return (
          <div className="card" key={s.id}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
              <div>
                <h2 style={{ marginBottom: 4 }}>{s.name}</h2>
                <span className={`status ${status}`}>{s.lastSyncStatus === "error" ? "Sync failed" : SOURCE_LABEL[s.source]}</span>
                <div className="muted" style={{ marginTop: 6 }}>
                  {s.source === "none" ? "No data" : s.lastSyncAt ? `Last synced ${s.lastSyncAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST` : "Not synced yet"}
                </div>
                {s.lastSyncError && <div className="banner error" style={{ marginTop: 8 }}>{s.lastSyncError}</div>}
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "start" }}>
                {s.source !== "none" && (
                  <ActionForm action={syncNowAction} submit="Sync now">
                    <input type="hidden" name="storeId" value={s.id} />
                  </ActionForm>
                )}
                {s.source === "live" && (
                  <form action={disconnectAction} style={{ marginTop: 8 }}>
                    <input type="hidden" name="storeId" value={s.id} />
                    <button className="btn secondary">Disconnect and delete data</button>
                  </form>
                )}
              </div>
            </div>

            {s.source === "env" && (
              <p className="muted">
                Using server environment variables: {REQUIRED_ENV[s.marketplace].required.map((k) => <code key={k} style={{ marginRight: 6 }}>{k}</code>)}
              </p>
            )}

            {fields.length > 0 && (
              <details open={s.marketplace !== "amazon" && s.source !== "live" && s.source !== "env"}>
                <summary>{s.source === "live" && !amazonUploads ? "Update credentials" : s.marketplace === "amazon" ? "Connect with SP-API keys (needs developer access)" : "Connect account"}</summary>
                <ActionForm action={saveCredentialsAction} submit="Save and sync">
                  <input type="hidden" name="storeId" value={s.id} />
                  <div className="form-grid">
                    {fields.map((f) => (
                      <label key={f.key}>
                        {f.label}
                        {f.optional ? " (optional)" : ""}
                        <input
                          name={f.key}
                          type={f.secret ? "password" : "text"}
                          autoComplete="off"
                          defaultValue={f.secret ? "" : (saved[f.key] ?? "")}
                          placeholder={f.secret && saved[f.key] ? "saved; leave blank to keep" : f.placeholder}
                        />
                      </label>
                    ))}
                  </div>
                  {s.marketplace === "amazon" && <p className="muted">Leave the four Ads API fields empty to sync sales and inventory only.</p>}
                </ActionForm>
              </details>
            )}

            {REPORT_KINDS[s.marketplace].length > 0 && (
              <details open={(s.marketplace === "meesho" || s.marketplace === "amazon") && !apiAmazon && (s.source !== "live" || files[i].length > 0)}>
                <summary>{apiAmazon ? "Upload Brand Analytics reports (Search Query / Search Catalog Performance)" : s.marketplace === "amazon" ? "Upload Seller Central reports (no API access needed)" : "Upload reports"}</summary>
                {s.marketplace === "amazon" && (
                  <div className="report-guide">
                    <p className="muted">
                      Download these from Seller Central for the same date range and upload them together. The first three are enough to fill the dashboard,
                      Campaigns, Search terms and Products. CSV, TXT and XLSX all work, and the report type is detected for you.
                    </p>
                    <ol>
                      {AMAZON_GUIDE.filter((g) => !apiAmazon || g.title.startsWith("Brand Analytics")).map((g) => (
                        <li key={g.title}>
                          <strong>{g.title}</strong> {g.required ? <span className="status good">Start here</span> : <span className="muted">(optional)</span>}
                          <div className="muted">{g.where}</div>
                          <div>{g.gives}</div>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
                <ActionForm action={uploadReportAction} submit="Upload and sync" encType="multipart/form-data">
                  <input type="hidden" name="storeId" value={s.id} />
                  <div className="form-grid">
                    <label>
                      Report type
                      <select name="kind">
                        {REPORT_KINDS[s.marketplace].filter(([k]) => !apiAmazon || k === "auto" || k === "amazon_sqp" || k === "amazon_scp").map(([k, label]) => (
                          <option key={k} value={k}>{label}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Report file(s)
                      <input type="file" name="file" accept=".csv,.tsv,.txt,.xlsx,text/csv" multiple required />
                    </label>
                    {amazonUploads && (
                      <>
                        <label>
                          Report period from (only needed for the Child Item report on its own)
                          <input type="date" name="from" />
                        </label>
                        <label>
                          Report period to
                          <input type="date" name="to" />
                        </label>
                      </>
                    )}
                  </div>
                </ActionForm>
                {files[i].length > 0 && (
                  <table style={{ marginTop: 12 }}>
                    <thead><tr><th>File</th><th className="left">Type</th><th>Uploaded</th><th /></tr></thead>
                    <tbody>
                      {files[i].map((f) => (
                        <tr key={f.id}>
                          <td>{f.name}</td>
                          <td className="left">{KIND_LABEL[f.kind] ?? f.kind}</td>
                          <td>{f.uploadedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                          <td>
                            <form action={deleteReportAction}>
                              <input type="hidden" name="storeId" value={s.id} />
                              <input type="hidden" name="fileId" value={f.id} />
                              <button className="link-btn">Remove</button>
                            </form>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </details>
            )}

            {(s.marketplace !== "amazon" || amazonUploads) && (
              <details>
                <summary>Fee defaults</summary>
                <ActionForm action={saveStoreSettingsAction} submit="Save fees">
                  <input type="hidden" name="storeId" value={s.id} />
                  <div className="form-grid">
                    {s.marketplace !== "meesho" && (
                      <label>
                        Commission %
                        <input name="commissionPct" type="number" step="any" defaultValue={typeof s.settings.commissionPct === "number" ? s.settings.commissionPct * 100 : s.marketplace === "amazon" ? 15 : 14} />
                      </label>
                    )}
                    <label>
                      Shipping + fixed fees per unit ₹
                      <input name="fulfilmentFee" type="number" step="any" defaultValue={typeof s.settings.fulfilmentFee === "number" ? s.settings.fulfilmentFee : s.marketplace === "meesho" ? 50 : 70} />
                    </label>
                  </div>
                </ActionForm>
              </details>
            )}
          </div>
        );
      })}
    </>
  );
}

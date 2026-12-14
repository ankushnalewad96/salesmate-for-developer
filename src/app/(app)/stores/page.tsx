import { deleteReportAction, disconnectAction, saveCredentialsAction, saveStoreSettingsAction, syncNowAction, uploadReportAction } from "@/app/actions/workspace";
import { ActionForm } from "@/components/ActionForm";
import { requireContext } from "@/lib/auth/session";
import { REQUIRED_ENV } from "@/lib/connectors/registry";
import { decryptJson } from "@/lib/crypto";
import { CREDENTIAL_FIELDS, listReportFiles, listStores } from "@/lib/services/stores";

const REPORT_KINDS = {
  amazon: [],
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
              <details open={s.source !== "live" && s.source !== "env"}>
                <summary>{s.source === "live" ? "Update credentials" : "Connect account"}</summary>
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
              <details open={s.marketplace === "meesho" && s.source !== "live"}>
                <summary>Upload reports</summary>
                <ActionForm action={uploadReportAction} submit="Upload and sync" encType="multipart/form-data">
                  <input type="hidden" name="storeId" value={s.id} />
                  <div className="form-grid">
                    <label>
                      Report type
                      <select name="kind">
                        {REPORT_KINDS[s.marketplace].map(([k, label]) => (
                          <option key={k} value={k}>{label}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      CSV file(s)
                      <input type="file" name="file" accept=".csv,.tsv,.txt,text/csv" multiple required />
                    </label>
                  </div>
                </ActionForm>
                {files[i].length > 0 && (
                  <table style={{ marginTop: 12 }}>
                    <thead><tr><th>File</th><th className="left">Type</th><th>Uploaded</th><th /></tr></thead>
                    <tbody>
                      {files[i].map((f) => (
                        <tr key={f.id}>
                          <td>{f.name}</td>
                          <td className="left">{f.kind}</td>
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

            {s.marketplace !== "amazon" && (
              <details>
                <summary>Fee defaults</summary>
                <ActionForm action={saveStoreSettingsAction} submit="Save fees">
                  <input type="hidden" name="storeId" value={s.id} />
                  <div className="form-grid">
                    {s.marketplace === "flipkart" && (
                      <label>
                        Commission %
                        <input name="commissionPct" type="number" step="any" defaultValue={typeof s.settings.commissionPct === "number" ? s.settings.commissionPct * 100 : 14} />
                      </label>
                    )}
                    <label>
                      Shipping + fixed fees per unit ₹
                      <input name="fulfilmentFee" type="number" step="any" defaultValue={typeof s.settings.fulfilmentFee === "number" ? s.settings.fulfilmentFee : s.marketplace === "flipkart" ? 70 : 50} />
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

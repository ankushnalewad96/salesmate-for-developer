import { allConnectors, REQUIRED_ENV } from "@/lib/connectors/registry";

export const dynamic = "force-dynamic";

export default function Connections() {
  return (
    <>
      <h1>Connections</h1>
      <p className="sub">Each marketplace runs on sample data until its credentials are set as environment variables (see <code>.env.example</code>).</p>
      {allConnectors().map((c) => {
        const live = c.mode() === "live";
        return (
          <div className="card" key={c.id}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <h2>{c.name}</h2>
              <span className={`status ${live ? "good" : "warning"}`}>{live ? "Connected" : "Sample data"}</span>
            </div>
            <div className="muted" style={{ marginBottom: 8 }}>
              Supports: {Object.entries(c.capabilities).filter(([, v]) => v).map(([k]) => ({ sales: "sales & orders", inventory: "inventory", ads: "ad reports", adWrites: "automated bid/budget changes", buyBox: "Buy Box" })[k as keyof typeof c.capabilities]).join(", ")}
            </div>
            <div>
              Required:{" "}
              {REQUIRED_ENV[c.id].required.map((v) => (
                <code key={v} style={{ marginRight: 8 }}>{v}{process.env[v] ? " ✓" : ""}</code>
              ))}
            </div>
            <div className="muted" style={{ marginTop: 6 }}>
              Optional:{" "}
              {REQUIRED_ENV[c.id].optional.map((v) => (
                <code key={v} style={{ marginRight: 8 }}>{v}{process.env[v] ? " ✓" : ""}</code>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}

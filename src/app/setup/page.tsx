import Link from "next/link";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { missingSetup, optionalSetup } from "@/lib/setup";

export const dynamic = "force-dynamic";

async function databaseReachable(): Promise<boolean | null> {
  if (!process.env.DATABASE_URL) return null;
  try {
    const db = await getDb();
    await db.execute(sql`select 1`);
    return true;
  } catch (e) {
    console.error("setup: database check failed", e);
    return false;
  }
}

export default async function SetupPage() {
  const missing = missingSetup();
  const optional = optionalSetup();
  const db = await databaseReachable();
  return (
    <div className="auth-shell">
      <div className="setup-card">
        <h1>Site setup</h1>
        {missing.length === 0 && db !== false ? (
          <p>Everything required is configured. <Link href="/login">Go to sign in</Link>.</p>
        ) : (
          <>
            <p className="sub">
              The site is running, but a few settings are missing. Add them in your Vercel project, then redeploy (Deployments → ⋯ → Redeploy).
              Until then visitors can still use <strong>Try the demo</strong>.
            </p>
            {db === false && (
              <div className="banner error" role="alert">
                DATABASE_URL is set but the database can&apos;t be reached. Check the connection string and that the database is running.
              </div>
            )}
            <ol className="setup-list">
              {missing.map((m) => (
                <li key={m.key}>
                  <code>{m.key}</code>
                  <span>{m.why}</span>
                  <span className="muted">{m.how}</span>
                </li>
              ))}
            </ol>
            <p className="muted">
              <Link href="/login">Back to sign in</Link>
            </p>
          </>
        )}
        {optional.length > 0 && (
          <>
            <h2 style={{ margin: "8px 0 0" }}>Optional: paid plans</h2>
            <ol className="setup-list">
              {optional.map((m) => (
                <li key={m.key}>
                  <code>{m.key}</code>
                  <span>{m.why}</span>
                  <span className="muted">{m.how}</span>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}

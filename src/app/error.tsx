"use client";

import Link from "next/link";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="auth-shell">
      <div className="setup-card">
        <h1>Something went wrong</h1>
        <p className="sub">The page couldn&apos;t load. If this site was just deployed, it may still need its database or keys.</p>
        <p>
          <button className="btn" onClick={reset}>Try again</button>
        </p>
        <p className="muted">
          <Link href="/setup">Check site setup</Link> · <Link href="/login">Sign in</Link>
          {error.digest && <> · Error {error.digest}</>}
        </p>
      </div>
    </div>
  );
}

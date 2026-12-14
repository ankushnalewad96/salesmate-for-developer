import type { Metadata } from "next";
import Link from "next/link";
import { allConnectors } from "@/lib/connectors/registry";
import "./globals.css";

export const metadata: Metadata = {
  title: "Seller Analytics",
  description: "Sales, advertising and profit analytics for Amazon, Flipkart and Meesho sellers",
};

const NAV = [
  ["/", "Dashboard"],
  ["/campaigns", "Campaigns"],
  ["/search-terms", "Search terms"],
  ["/products", "Products & profit"],
  ["/automation", "Automation rules"],
  ["/alerts", "Alerts"],
  ["/connections", "Connections"],
] as const;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const sample = allConnectors().filter((c) => c.mode() === "sample").map((c) => c.name);
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <aside className="sidebar">
            <div className="brand">
              Seller Analytics
              <small>Amazon · Flipkart · Meesho</small>
            </div>
            <nav className="nav">
              {NAV.map(([href, label]) => (
                <Link key={href} href={href}>
                  {label}
                </Link>
              ))}
            </nav>
          </aside>
          <main className="main">
            {sample.length > 0 && (
              <div className="banner">
                Showing sample data for {sample.join(", ")}. Add API credentials on the <Link href="/connections">Connections</Link> page to see your own numbers.
              </div>
            )}
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}

import Link from "next/link";
import { BRAND } from "@/lib/brand";

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mk">
      <header className="mk-header">
        <Link href="/" className="mk-logo">{BRAND}</Link>
        <nav>
          <Link href="/home#features">Features</Link>
          <Link href="/pricing">Pricing</Link>
          <Link href="/login">Sign in</Link>
          <Link href="/signup" className="btn">Start free trial</Link>
        </nav>
      </header>
      {children}
      <footer className="mk-footer">
        <span>© {new Date().getFullYear()} {BRAND}</span>
        <span className="muted">Made for Indian marketplace sellers and agencies</span>
      </footer>
    </div>
  );
}

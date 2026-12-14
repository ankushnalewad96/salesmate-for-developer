import Link from "next/link";
import { requireSuperAdmin } from "@/lib/admin";
import { BRAND } from "@/lib/brand";
import { SideNav } from "@/components/SideNav";

export const dynamic = "force-dynamic";

const NAV: { group: string; items: [string, string][] }[] = [
  { group: "Platform", items: [["/admin", "Overview & customers"], ["/admin/plans", "Plans & prices"]] },
];

/** The platform owner's panel. Only SUPER_ADMIN_EMAILS can open it; everyone else gets a 404. */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireSuperAdmin();
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          {BRAND}
          <small>Platform admin</small>
        </div>
        <SideNav groups={NAV} />
        <div className="me">
          <div className="muted">{user.email}</div>
          <div className="muted">Super admin</div>
          <Link href="/" className="link-btn">Back to the app</Link>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}

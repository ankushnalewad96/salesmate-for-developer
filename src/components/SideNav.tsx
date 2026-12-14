"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Sidebar links. A client component so the current page stays highlighted after client-side navigation (layouts don't re-render). */
export function SideNav({ groups }: { groups: { group: string; items: [string, string][] }[] }) {
  const path = usePathname() ?? "/";
  return (
    <nav className="nav">
      {groups.map((g) => (
        <div key={g.group}>
          <div className="nav-group">{g.group}</div>
          {g.items.map(([href, label]) => (
            <Link key={href} href={href} aria-current={path === href || (href !== "/" && path.startsWith(`${href}/`)) ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MARKETPLACE_LABEL } from "@/lib/format";
import { RANGE_OPTIONS } from "@/lib/filters";
import { MARKETPLACES, type MarketplaceId } from "@/lib/types";

export function FilterBar({ marketplaces, days, rangeLabel, allowed = MARKETPLACES, errors = [] }: { marketplaces: MarketplaceId[]; days: number; rangeLabel: string; allowed?: MarketplaceId[]; errors?: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const push = (next: Record<string, string>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) sp.set(k, v);
    router.push(`${pathname}?${sp.toString()}`);
  };

  const all = marketplaces.length === MARKETPLACES.length;
  const toggle = (mp: MarketplaceId) => {
    // Clicking a marketplace while "All" is active focuses on just that one.
    const next = all ? [mp] : marketplaces.includes(mp) ? marketplaces.filter((m) => m !== mp) : [...marketplaces, mp];
    push({ mp: (next.length ? next : MARKETPLACES).join(",") });
  };

  return (
    <>
    <div className="filters" role="toolbar" aria-label="Filters">
      <div className="seg" aria-label="Marketplace">
        <button aria-pressed={all} onClick={() => push({ mp: MARKETPLACES.join(",") })}>All</button>
        {allowed.map((mp) => (
          <button key={mp} aria-pressed={!all && marketplaces.includes(mp)} onClick={() => toggle(mp)}>
            {MARKETPLACE_LABEL[mp]}
          </button>
        ))}
      </div>
      <div className="seg" aria-label="Date range">
        {RANGE_OPTIONS.map((d) => (
          <button key={d} aria-pressed={d === days} onClick={() => push({ days: String(d) })}>
            {d}d
          </button>
        ))}
      </div>
      <span className="range-label">{rangeLabel}</span>
    </div>
    {errors.map((e) => (
      <div key={e} className="banner error" role="alert">
        <span className="status critical">Couldn&apos;t load</span> {e}
      </div>
    ))}
    </>
  );
}

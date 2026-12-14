"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { MARKETPLACE_LABEL } from "@/lib/format";
import { RANGE_OPTIONS } from "@/lib/filters";
import { MARKETPLACES, type MarketplaceId } from "@/lib/types";

export function FilterBar({
  marketplaces,
  days,
  rangeLabel,
  compareLabel,
  range,
  allowed = MARKETPLACES,
  errors = [],
  tags = [],
  tag = null,
  q = "",
  searchPlaceholder,
}: {
  marketplaces: MarketplaceId[];
  days: number;
  rangeLabel: string;
  compareLabel?: string;
  range?: { from: string; to: string };
  allowed?: MarketplaceId[];
  errors?: string[];
  tags?: string[];
  tag?: string | null;
  q?: string;
  /** Shows a search box filtering the page's rows */
  searchPlaceholder?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [custom, setCustom] = useState(days === 0);
  const [query, setQuery] = useState(q);

  const push = (next: Record<string, string | null>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v == null || v === "") sp.delete(k);
      else sp.set(k, v);
    }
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
            <button key={d} aria-pressed={!custom && d === days} onClick={() => (setCustom(false), push({ days: String(d), from: null, to: null }))}>
              {d}d
            </button>
          ))}
          <button aria-pressed={custom} onClick={() => setCustom(true)}>Custom</button>
        </div>
        {custom && (
          <form
            className="inline-form custom-range"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              push({ from: String(f.get("from")), to: String(f.get("to")), days: null });
            }}
          >
            <input type="date" name="from" defaultValue={range?.from} required aria-label="From" />
            <span className="muted">to</span>
            <input type="date" name="to" defaultValue={range?.to} required aria-label="To" />
            <button className="btn secondary">Apply</button>
          </form>
        )}
        <span className="range-label">
          {rangeLabel}
          {compareLabel && <span className="muted"> compared to {compareLabel}</span>}
        </span>
        {tags.length > 0 && (
          <select aria-label="Tag" value={tag ?? ""} onChange={(e) => push({ tag: e.target.value || null })}>
            <option value="">All tags</option>
            {tags.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        )}
        {searchPlaceholder && (
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              push({ q: query.trim() || null });
            }}
          >
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={searchPlaceholder} aria-label="Search rows" />
          </form>
        )}
      </div>
      {errors.map((e) => (
        <div key={e} className="banner error" role="alert">
          <span className="status critical">Couldn&apos;t load</span> {e}
        </div>
      ))}
    </>
  );
}

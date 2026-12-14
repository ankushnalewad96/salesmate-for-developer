import Link from "next/link";
import { Suspense } from "react";
import { syncWorkspaceAction } from "@/app/actions/workspace";
import { atLeast } from "@/lib/roles";
import { FilterBar } from "@/components/FilterBar";
import { SavedViews } from "@/components/SavedViews";
import { fmtKind } from "@/lib/format";
import { delta, type AdMetrics } from "@/lib/kpi";
import { signedPct } from "@/lib/format";
import { METRICS, type MetricKey } from "@/lib/reports";
import type { loadPage } from "@/lib/page-data";
import type { MarketplaceId } from "@/lib/types";

type Page = Awaited<ReturnType<typeof loadPage>>;
export type SP = Record<string, string | string[] | undefined>;

/** Builds a link to the current page with some query params changed. */
export function hrefWith(path: string, sp: SP, next: Record<string, string | null>) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string") u.set(k, v);
  for (const [k, v] of Object.entries(next)) {
    if (v == null) u.delete(k);
    else u.set(k, v);
  }
  const s = u.toString();
  return s ? `${path}?${s}` : path;
}

/** Title, filters, sync status, sync and export: the top of every report page. */
export function ReportHeader({ page, title, sub, exportReport, sp, allowed, searchPlaceholder }: { page: Page; title: string; sub?: React.ReactNode; exportReport?: string; sp: SP; allowed?: MarketplaceId[]; searchPlaceholder?: string }) {
  const { filters, current, rangeLabel, compareLabel, tags } = page;
  return (
    <>
      <div className="report-head">
        <div>
          <h1>{title}</h1>
          {sub && <p className="sub">{sub}</p>}
        </div>
        <div className="report-actions">
          {atLeast(page.workspace.role, "member") && (
            <form action={syncWorkspaceAction}>
              <button className="btn secondary" title="Pull the latest data from every connected store">Sync now</button>
            </form>
          )}
          {exportReport && (
            <a className="btn secondary" href={hrefWith(`/api/export/${exportReport}`, sp, {})} download>
              Export CSV
            </a>
          )}
        </div>
      </div>
      <Suspense>
        <FilterBar
          marketplaces={filters.marketplaces}
          days={filters.days}
          range={filters.range}
          rangeLabel={rangeLabel}
          compareLabel={compareLabel}
          errors={current.errors}
          allowed={allowed}
          tags={tags.all}
          tag={filters.tag}
          q={filters.q}
          searchPlaceholder={searchPlaceholder}
        />
        <SavedViews views={page.views} />
      </Suspense>
    </>
  );
}

/** KPI tiles for ad metrics with the change vs the previous period. */
export function MetricTiles({ m, prev, metrics }: { m: AdMetrics; prev: AdMetrics | null; metrics: MetricKey[] }) {
  return (
    <div className="tiles">
      {metrics.map((k) => {
        const def = METRICS[k];
        const cur = m[k];
        const p = prev?.[k] ?? null;
        return (
          <div className="tile" key={k}>
            <div className="label"><span>{def.label}</span></div>
            <div className="value">{fmtKind(cur, def.kind)}</div>
            <div className="delta">
              <Delta cur={cur} prev={p} goodWhen={def.goodWhen} /> {p != null && p !== 0 && <span className="muted">vs {fmtKind(p, def.kind)}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Delta({ cur, prev, goodWhen = "up" }: { cur: number | null; prev: number | null; goodWhen?: "up" | "down" }) {
  const d = delta(cur, prev);
  if (d == null) return <span className="muted">no data in previous period</span>;
  const dir = Math.abs(d) < 0.0005 ? null : d > 0 ? "up" : "down";
  const cls = dir == null ? "" : `${dir}-${dir === goodWhen ? "good" : "bad"}`;
  return (
    <span className={cls}>
      {dir === "up" ? "▲" : dir === "down" ? "▼" : ""} {signedPct(d)}
    </span>
  );
}

/** Link tabs that set one query param (metric pickers, D/W/M toggles). */
export function ParamTabs({ path, sp, param, options, current, label }: { path: string; sp: SP; param: string; options: [string, string][]; current: string; label: string }) {
  return (
    <div className="seg seg-sm" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <Link key={v} href={hrefWith(path, sp, { [param]: v })} aria-current={v === current ? "true" : undefined} scroll={false}>
          {text}
        </Link>
      ))}
    </div>
  );
}

export const GRAN_OPTIONS: [string, string][] = [["D", "D"], ["W", "W"], ["M", "M"]];
export const metricOptions = (keys: MetricKey[]): [string, string][] => keys.map((k) => [k, METRICS[k].label]);

export function TotalsRow({ m, cols, leading }: { m: AdMetrics; cols: MetricKey[]; leading: number }) {
  return (
    <tr className="totals">
      <td colSpan={leading}>Total</td>
      {cols.map((k) => (
        <td key={k}>{fmtKind(m[k], METRICS[k].kind)}</td>
      ))}
    </tr>
  );
}

export type { Page };

/** Controls above a taggable table; the page wraps them and the table in <form action={tagAction}>. */
export function TagBar({ entityType, tags, noun, readOnly }: { entityType: "campaign" | "product"; tags: string[]; noun: string; readOnly?: boolean }) {
  if (readOnly) return null;
  return (
    <div className="tag-bar">
      <input type="hidden" name="entityType" value={entityType} />
      <span className="muted">Tick {noun} below, then</span>
      <input name="tag" list={`tags-${entityType}`} placeholder="Tag name, e.g. Hero SKUs" aria-label="Tag name" />
      <datalist id={`tags-${entityType}`}>
        {tags.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <button className="btn secondary" name="op" value="add">Add tag</button>
      <button className="btn secondary" name="op" value="remove">Remove tag</button>
    </div>
  );
}

export function TagChips({ tags }: { tags: string[] }) {
  return tags.length ? (
    <span className="chips">
      {tags.map((t) => (
        <span key={t} className="chip">{t}</span>
      ))}
    </span>
  ) : null;
}

export interface Tile {
  label: string;
  cur: number | null;
  /** Leave out for a tile with no comparison (a current snapshot) */
  prev?: number | null;
  kind: import("@/lib/format").ValueKind;
  goodWhen?: "up" | "down";
  hint?: string;
}

/** KPI tiles for any metric list (retail, brand analytics). */
export function KpiTiles({ tiles }: { tiles: Tile[] }) {
  return (
    <div className="tiles">
      {tiles.map((t) => (
        <div className="tile" key={t.label} title={t.hint}>
          <div className="label"><span>{t.label}</span></div>
          <div className="value">{fmtKind(t.cur, t.kind)}</div>
          {t.prev !== undefined && (
            <div className="delta">
              <Delta cur={t.cur} prev={t.prev} goodWhen={t.goodWhen} /> {t.prev != null && t.prev !== 0 && <span className="muted">vs {fmtKind(t.prev, t.kind)}</span>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

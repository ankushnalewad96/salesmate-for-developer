import "server-only";
import { requireContext } from "./auth/session";
import { parseISODate } from "./dates";
import { applyTagFilter, tagsFor } from "./services/tags";
import { parseFilters } from "./filters";
import { loadWorkspaceDataset } from "./services/dataset";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const fmt = (s: string) => parseISODate(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Loads the signed-in workspace's data for the URL's filters (and optionally the previous period). */
export async function loadPage(searchParams: SearchParams, opts: { previous?: boolean } = {}) {
  const ctx = await requireContext();
  const filters = parseFilters(await searchParams);
  const [current, previous] = await Promise.all([
    loadWorkspaceDataset(ctx.db, ctx.workspace.id, filters.range, filters.marketplaces),
    opts.previous ? loadWorkspaceDataset(ctx.db, ctx.workspace.id, filters.compare, filters.marketplaces) : Promise.resolve(null),
  ]);
  const tags = await tagsFor(ctx.db, ctx.workspace.id);
  const cur = applyTagFilter(current, tags, filters.tag);
  const prev = previous ? applyTagFilter(previous, tags, filters.tag) : null;
  return {
    ...ctx,
    filters,
    current: cur,
    previous: prev,
    tags,
    rangeLabel: `${fmt(filters.range.from)} – ${fmt(filters.range.to)}`,
    compareLabel: `${fmt(filters.compare.from)} – ${fmt(filters.compare.to)}`,
  };
}

import { loadDataset } from "./data";
import { parseISODate, previousPeriod } from "./dates";
import { parseFilters } from "./filters";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const fmt = (s: string) => parseISODate(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export async function loadPage(searchParams: SearchParams, opts: { previous?: boolean } = {}) {
  const filters = parseFilters(await searchParams);
  const [current, previous] = await Promise.all([
    loadDataset(filters.range, filters.marketplaces),
    opts.previous ? loadDataset(previousPeriod(filters.range), filters.marketplaces) : Promise.resolve(null),
  ]);
  return { filters, current, previous, rangeLabel: `${fmt(filters.range.from)} – ${fmt(filters.range.to)}` };
}

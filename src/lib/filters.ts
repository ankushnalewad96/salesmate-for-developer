import { addDays, daysBetween, lastNDays, previousPeriod, today } from "./dates";
import { MARKETPLACES, type DateRange, type MarketplaceId } from "./types";

export const RANGE_OPTIONS = [7, 14, 30, 60, 90] as const;
const MAX_DAYS = 366;

export interface Filters {
  marketplaces: MarketplaceId[];
  /** Preset length, or 0 for a custom from/to range */
  days: number;
  range: DateRange;
  /** The period compared against (the same length immediately before) */
  compare: DateRange;
  /** Only campaigns/products with this tag */
  tag: string | null;
  /** Free-text filter on names, SKUs and search terms */
  q: string;
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** Reads ?mp=amazon,flipkart&days=30 (or &from=…&to=…), &tag=…, &q=… from the URL. */
export function parseFilters(sp: SP): Filters {
  const marketplaces = str(sp.mp)
    .split(",")
    .filter((m): m is MarketplaceId => (MARKETPLACES as string[]).includes(m));
  let range: DateRange;
  let days: number;
  const from = str(sp.from);
  const to = str(sp.to);
  if (isDate(from) && isDate(to) && from <= to) {
    const end = to > today() ? today() : to;
    range = { from: from < addDays(end, -(MAX_DAYS - 1)) ? addDays(end, -(MAX_DAYS - 1)) : from, to: end };
    days = 0;
  } else {
    const d = Number(sp.days);
    days = (RANGE_OPTIONS as readonly number[]).includes(d) ? d : 30;
    range = lastNDays(days);
  }
  return {
    marketplaces: marketplaces.length ? marketplaces : MARKETPLACES,
    days,
    range,
    compare: previousPeriod(range),
    tag: str(sp.tag).trim() || null,
    q: str(sp.q).trim(),
  };
}

export const rangeDays = (f: Filters) => daysBetween(f.range);

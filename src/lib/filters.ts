import { lastNDays } from "./dates";
import { MARKETPLACES, type DateRange, type MarketplaceId } from "./types";

export const RANGE_OPTIONS = [7, 14, 30, 60, 90] as const;

export interface Filters {
  marketplaces: MarketplaceId[];
  days: number;
  range: DateRange;
}

type SP = Record<string, string | string[] | undefined>;

/** Reads ?mp=amazon,flipkart&days=30 from the URL. */
export function parseFilters(sp: SP): Filters {
  const rawMp = typeof sp.mp === "string" ? sp.mp.split(",") : [];
  const marketplaces = rawMp.filter((m): m is MarketplaceId => (MARKETPLACES as string[]).includes(m));
  const d = Number(sp.days);
  const days = (RANGE_OPTIONS as readonly number[]).includes(d) ? d : 30;
  return { marketplaces: marketplaces.length ? marketplaces : MARKETPLACES, days, range: lastNDays(days) };
}

import { allConnectors } from "./connectors/registry";
import type { Dataset, DateRange, MarketplaceId } from "./types";

export interface LoadedDataset extends Dataset {
  /** Marketplaces that failed to load, with the reason; the rest of the data is still shown */
  errors: string[];
}

const TTL_MS = 30 * 60_000;
const cache = new Map<string, { at: number; value: Promise<LoadedDataset> }>();

/** Pull everything the app needs for a date range from the selected marketplaces. */
export function loadDataset(range: DateRange, marketplaces?: MarketplaceId[]): Promise<LoadedDataset> {
  const key = `${range.from}|${range.to}|${(marketplaces ?? []).join(",")}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = load(range, marketplaces);
  cache.set(key, { at: Date.now(), value });
  // Don't cache failures of the whole load.
  value.catch(() => cache.delete(key));
  return value;
}

async function load(range: DateRange, marketplaces?: MarketplaceId[]): Promise<LoadedDataset> {
  const selected = allConnectors().filter((c) => !marketplaces || marketplaces.includes(c.id));
  const parts = await Promise.all(
    selected.map(async (c) => {
      try {
        const [products, sales, camp, ads] = await Promise.all([c.getProducts(), c.getSales(range), c.getCampaigns(), c.getAdPerformance(range)]);
        return { products, sales, ads, ...camp, error: null };
      } catch (e) {
        return { products: [], sales: [], ads: [], campaigns: [], keywords: [], error: `${c.name}: ${(e as Error).message}` };
      }
    }),
  );
  const errors = parts.map((p) => p.error).filter((e): e is string => e != null);
  return {
    range,
    errors,
    products: parts.flatMap((p) => p.products),
    sales: parts.flatMap((p) => p.sales),
    campaigns: parts.flatMap((p) => p.campaigns),
    keywords: parts.flatMap((p) => p.keywords),
    ads: parts.flatMap((p) => p.ads),
  };
}

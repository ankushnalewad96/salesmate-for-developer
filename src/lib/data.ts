import { allConnectors } from "./connectors/registry";
import type { Dataset, DateRange, MarketplaceId } from "./types";

/** Pull everything the app needs for a date range from the selected marketplaces. */
export async function loadDataset(range: DateRange, marketplaces?: MarketplaceId[]): Promise<Dataset> {
  const selected = allConnectors().filter((c) => !marketplaces || marketplaces.includes(c.id));
  const parts = await Promise.all(
    selected.map(async (c) => {
      const [products, sales, camp, ads] = await Promise.all([
        c.getProducts(),
        c.getSales(range),
        c.getCampaigns(),
        c.getAdPerformance(range),
      ]);
      return { products, sales, ads, ...camp };
    }),
  );
  return {
    range,
    products: parts.flatMap((p) => p.products),
    sales: parts.flatMap((p) => p.sales),
    campaigns: parts.flatMap((p) => p.campaigns),
    keywords: parts.flatMap((p) => p.keywords),
    ads: parts.flatMap((p) => p.ads),
  };
}

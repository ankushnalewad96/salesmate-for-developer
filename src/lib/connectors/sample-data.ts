/**
 * Deterministic sample data so the app is fully usable before any marketplace
 * credentials are connected. Every number is generated from a seeded PRNG keyed by
 * marketplace + date, so the same day always shows the same figures.
 */
import { eachDay } from "../dates";
import type { AdDaily, Campaign, DateRange, Keyword, MarketplaceId, Product, SalesDaily } from "../types";

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rng(seed: string): () => number {
  let a = hash(seed);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

interface CatalogItem {
  key: string;
  title: string;
  category: string;
  price: number;
  cogs: number;
  baseDailyUnits: number;
  keywords: string[];
}

const CATALOG: CatalogItem[] = [
  { key: "BTL-1L", title: "Insulated Steel Water Bottle 1L", category: "Kitchen", price: 799, cogs: 260, baseDailyUnits: 22, keywords: ["steel water bottle", "insulated bottle 1 litre", "hot and cold bottle"] },
  { key: "YGM-6MM", title: "Anti-Slip Yoga Mat 6mm", category: "Sports", price: 1199, cogs: 410, baseDailyUnits: 12, keywords: ["yoga mat", "yoga mat for women", "exercise mat 6mm"] },
  { key: "EBD-X2", title: "Wireless Earbuds X2 (40h playback)", category: "Electronics", price: 1799, cogs: 820, baseDailyUnits: 18, keywords: ["wireless earbuds", "bluetooth earphones", "earbuds under 2000"] },
  { key: "LBX-3C", title: "3-Compartment Lunch Box", category: "Kitchen", price: 549, cogs: 170, baseDailyUnits: 15, keywords: ["lunch box", "steel lunch box office", "tiffin box"] },
  { key: "CTN-KRT", title: "Cotton Kurta Set (Women)", category: "Fashion", price: 999, cogs: 340, baseDailyUnits: 20, keywords: ["kurta set women", "cotton kurta", "ethnic wear women"] },
  { key: "LED-DSK", title: "Rechargeable LED Desk Lamp", category: "Home", price: 899, cogs: 360, baseDailyUnits: 9, keywords: ["desk lamp", "study lamp rechargeable", "led table lamp"] },
  { key: "PHC-MAG", title: "Magnetic Phone Car Mount", category: "Electronics", price: 449, cogs: 120, baseDailyUnits: 25, keywords: ["car phone holder", "magnetic mobile holder", "phone stand car"] },
  { key: "SKN-SRM", title: "Vitamin C Face Serum 30ml", category: "Beauty", price: 649, cogs: 150, baseDailyUnits: 16, keywords: ["vitamin c serum", "face serum glowing skin", "serum for dark spots"] },
];

interface MarketplaceProfile {
  /** Scales volume relative to the catalog base */
  volume: number;
  priceFactor: number;
  referralFeePct: number;
  fulfilmentFee: number;
  listingPrefix: string;
  adTypes: Campaign["type"][];
  hasAds: boolean;
  hasBuyBox: boolean;
  /** Which catalog items are listed on this marketplace */
  listed: string[];
}

export const PROFILES: Record<MarketplaceId, MarketplaceProfile> = {
  amazon: {
    volume: 1,
    priceFactor: 1,
    referralFeePct: 0.12,
    fulfilmentFee: 72,
    listingPrefix: "B0",
    adTypes: ["Sponsored Products", "Sponsored Brands", "Sponsored Display"],
    hasAds: true,
    hasBuyBox: true,
    listed: CATALOG.map((c) => c.key),
  },
  flipkart: {
    volume: 0.7,
    priceFactor: 0.97,
    referralFeePct: 0.14,
    fulfilmentFee: 65,
    listingPrefix: "FSN",
    adTypes: ["Product Listing Ads", "Display Ads"],
    hasAds: true,
    hasBuyBox: true,
    listed: ["BTL-1L", "EBD-X2", "LBX-3C", "CTN-KRT", "PHC-MAG", "SKN-SRM"],
  },
  meesho: {
    volume: 0.45,
    priceFactor: 0.88,
    referralFeePct: 0,
    fulfilmentFee: 48,
    listingPrefix: "MSH",
    adTypes: ["Product Listing Ads"],
    hasAds: false,
    hasBuyBox: false,
    listed: ["BTL-1L", "LBX-3C", "CTN-KRT", "PHC-MAG"],
  },
};

const SEARCH_TERM_VARIANTS = ["", " for men", " best", " under 1000", " combo", " brand", " online"];

export function sampleProducts(mp: MarketplaceId): Product[] {
  const p = PROFILES[mp];
  return CATALOG.filter((c) => p.listed.includes(c.key)).map((c, i) => {
    const r = rng(`${mp}:product:${c.key}`);
    const price = Math.round(c.price * p.priceFactor);
    // Make a couple of SKUs deliberately low on stock so inventory alerts have something to show.
    const lowStock = (mp === "amazon" && c.key === "EBD-X2") || (mp === "flipkart" && c.key === "PHC-MAG");
    const daily = c.baseDailyUnits * p.volume;
    return {
      marketplace: mp,
      sku: `${c.key}`,
      listingId: `${p.listingPrefix}${(hash(mp + c.key) % 1e8).toString(36).toUpperCase().padStart(8, "0")}`,
      title: c.title,
      category: c.category,
      price,
      cogs: c.cogs,
      referralFeePct: p.referralFeePct,
      fulfilmentFee: p.fulfilmentFee,
      stock: Math.round(lowStock ? daily * (4 + r() * 4) : daily * (25 + r() * 60)),
      inboundStock: lowStock ? 0 : Math.round(daily * r() * 20),
      buyBoxPct: p.hasBuyBox ? round2(mp === "amazon" && i === 5 ? 0.62 : 0.85 + r() * 0.15) : null,
      rank: Math.round(200 + r() * 8000),
    };
  });
}

/** Seasonal multiplier: weekend lift plus a slow upward trend and a sale-week bump. */
function demandFactor(date: string, mp: MarketplaceId): number {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = d.getUTCDay();
  const weekend = dow === 0 || dow === 6 ? 1.18 : 1;
  const dayOfYear = Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86_400_000);
  const trend = 1 + 0.12 * Math.sin((dayOfYear / 365) * 2 * Math.PI);
  const r = rng(`${mp}:demand:${date}`)();
  return weekend * trend * (0.85 + r * 0.3);
}

export function sampleSales(mp: MarketplaceId, range: DateRange): SalesDaily[] {
  const products = sampleProducts(mp);
  const rows: SalesDaily[] = [];
  for (const date of eachDay(range)) {
    const f = demandFactor(date, mp);
    for (const prod of products) {
      const c = CATALOG.find((x) => x.key === prod.sku)!;
      const r = rng(`${mp}:sales:${prod.sku}:${date}`);
      const units = Math.max(0, Math.round(c.baseDailyUnits * PROFILES[mp].volume * f * (0.75 + r() * 0.5)));
      const orders = Math.max(0, units - Math.floor(units * 0.08 * r()));
      const sessions = Math.round(units / (0.08 + r() * 0.06));
      rows.push({
        date,
        marketplace: mp,
        sku: prod.sku,
        orders,
        units,
        revenue: units * prod.price,
        returns: Math.floor(units * (mp === "meesho" ? 0.12 : 0.05) * r() * 2),
        sessions,
      });
    }
  }
  return rows;
}

export function sampleCampaigns(mp: MarketplaceId): { campaigns: Campaign[]; keywords: Keyword[] } {
  const p = PROFILES[mp];
  if (!p.hasAds) return { campaigns: [], keywords: [] };
  const campaigns: Campaign[] = [];
  const keywords: Keyword[] = [];
  for (const prod of sampleProducts(mp)) {
    const c = CATALOG.find((x) => x.key === prod.sku)!;
    const r = rng(`${mp}:campaign:${prod.sku}`);
    const type = p.adTypes[0];
    const auto: Campaign = {
      id: `${mp}-${prod.sku}-auto`,
      marketplace: mp,
      name: `${c.title.split(" ").slice(0, 3).join(" ")} | ${mp === "amazon" ? "SP" : "PLA"} | Auto`,
      type,
      state: "enabled",
      dailyBudget: Math.round((500 + r() * 1000) / 50) * 50,
      targetAcos: 0.25,
      skus: [prod.sku],
    };
    const manual: Campaign = {
      ...auto,
      id: `${mp}-${prod.sku}-manual`,
      name: auto.name.replace("Auto", "Manual Exact"),
      dailyBudget: Math.round((900 + r() * 1300) / 50) * 50,
    };
    campaigns.push(auto, manual);
    keywords.push({
      id: `${auto.id}-kw-auto`,
      marketplace: mp,
      campaignId: auto.id,
      text: "(auto targeting)",
      matchType: "auto",
      bid: round2(4 + r() * 10),
      state: "enabled",
    });
    c.keywords.forEach((text, i) => {
      keywords.push({
        id: `${manual.id}-kw-${i}`,
        marketplace: mp,
        campaignId: manual.id,
        text,
        matchType: i === 2 ? "phrase" : "exact",
        bid: round2(5 + r() * 15),
        state: "enabled",
      });
    });
    if (p.adTypes[1]) {
      const brand: Campaign = {
        ...auto,
        id: `${mp}-${prod.sku}-brand`,
        name: auto.name.replace(/\| (SP|PLA) \| Auto/, `| ${p.adTypes[1] === "Sponsored Brands" ? "SB" : "Display"} | Brand`),
        type: p.adTypes[1],
        dailyBudget: 400,
      };
      campaigns.push(brand);
      keywords.push({
        id: `${brand.id}-kw-0`,
        marketplace: mp,
        campaignId: brand.id,
        text: c.keywords[0],
        matchType: "broad",
        bid: round2(6 + r() * 10),
        state: "enabled",
      });
    }
  }
  return { campaigns, keywords };
}

export function sampleAds(mp: MarketplaceId, range: DateRange): AdDaily[] {
  const { campaigns, keywords } = sampleCampaigns(mp);
  const products = sampleProducts(mp);
  const rows: AdDaily[] = [];
  for (const date of eachDay(range)) {
    const f = demandFactor(date, mp);
    for (const kw of keywords) {
      const camp = campaigns.find((c) => c.id === kw.campaignId)!;
      const prod = products.find((p) => p.sku === camp.skus[0])!;
      const base = rng(`${mp}:kwprofile:${kw.id}`);
      // Each keyword has a stable "quality": some are efficient, some burn money.
      const quality = base();
      const terms =
        kw.matchType === "exact"
          ? [kw.text]
          : SEARCH_TERM_VARIANTS.slice(0, 3 + Math.floor(base() * 3)).map((v, i) =>
              kw.matchType === "auto" && i === 0 ? prod.title.toLowerCase().split(" ").slice(0, 3).join(" ") : `${kw.text === "(auto targeting)" ? prod.category.toLowerCase() : kw.text}${v}`,
            );
      terms.forEach((term, ti) => {
        const r = rng(`${mp}:ad:${kw.id}:${ti}:${date}`);
        const termQuality = rng(`${mp}:termq:${kw.id}:${ti}`)();
        const impressions = Math.round((1500 + r() * 2500) * f * (kw.matchType === "broad" || kw.matchType === "auto" ? 1.6 : 1) / terms.length);
        const ctr = 0.002 + 0.006 * quality + r() * 0.002;
        const clicks = Math.round(impressions * ctr);
        const cpc = kw.bid * (0.75 + r() * 0.25);
        const spend = round2(clicks * cpc);
        // Some search terms never convert: they are the "wasted spend" the rules should catch.
        const cvr = termQuality < 0.2 ? 0 : (0.025 + 0.085 * termQuality) * (0.7 + r() * 0.6);
        let adOrders = 0;
        for (let i = 0; i < clicks; i++) if (r() < cvr) adOrders++;
        rows.push({
          date,
          marketplace: mp,
          campaignId: camp.id,
          keywordId: kw.id,
          searchTerm: term,
          sku: prod.sku,
          impressions,
          clicks,
          spend,
          adOrders,
          adSales: adOrders * prod.price,
        });
      });
    }
  }
  return rows;
}

const csvRow = (cells: (string | number)[]) => cells.map((c) => `"${c}"`).join(",");

/**
 * Sample Brand Analytics reports for one week, in Amazon's column layout (without the
 * preamble line), so the demo's Search Query and Search Catalog pages have data.
 * Each query gets a share profile so every signal (visibility, click and conversion gaps,
 * winning) shows up.
 */
export function sampleBrandAnalytics(week: { from: string; to: string }): { sqp: string; scp: string } {
  const amazon = sampleProducts("amazon");
  const profiles = [
    // [impression share, click share, cart share, purchase share]
    [0.04, 0.09, 0.11, 0.13], // visibility gap: shoppers who see it buy it
    [0.22, 0.08, 0.08, 0.07], // click gap: seen but not clicked
    [0.18, 0.2, 0.12, 0.06], // conversion gap: clicked but not bought
    [0.2, 0.24, 0.26, 0.3], // winning
  ];
  const sqp = [
    csvRow(["Search Query", "Search Query Score", "Search Query Volume", "Impressions: Total Count", "Impressions: Brand Count", "Clicks: Total Count", "Clicks: Brand Count", "Cart Adds: Total Count", "Cart Adds: Brand Count", "Purchases: Total Count", "Purchases: Brand Count", "Reporting Date"]),
  ];
  let score = 0;
  const queries = CATALOG.flatMap((c) => c.keywords.map((k, i) => ({ k, i, c })));
  for (const { k, i, c } of queries) {
    const r = rng(`sqp:${k}:${week.to}`);
    const volume = Math.round(c.baseDailyUnits * 7 * (60 - i * 15) * (0.9 + r() * 0.2));
    const share = profiles[(hash(k) + i) % profiles.length].map((s) => s * (0.85 + r() * 0.3));
    const imp = volume * 14;
    const clk = Math.round(volume * 0.7);
    const cart = Math.round(clk * 0.2);
    const buy = Math.round(cart * 0.35);
    sqp.push(csvRow([k, ++score, volume, imp, Math.round(imp * share[0]), clk, Math.round(clk * share[1]), cart, Math.round(cart * share[2]), buy, Math.round(buy * share[3]), week.to]));
  }
  const scp = [csvRow(["ASIN", "Product Name", "Impressions: Impressions", "Clicks: Clicks", "Cart Adds: Cart Adds", "Purchases: Purchases", "Purchases: Search Traffic Sales", "Reporting Date"])];
  for (const p of amazon) {
    const c = CATALOG.find((x) => x.key === p.sku)!;
    const r = rng(`scp:${p.sku}:${week.to}`);
    const imp = Math.round(c.baseDailyUnits * 7 * 180 * (0.8 + r() * 0.4));
    const clk = Math.round(imp * (0.02 + r() * 0.04));
    const cart = Math.round(clk * (0.15 + r() * 0.15));
    const buy = Math.round(cart * (0.3 + r() * 0.3));
    scp.push(csvRow([p.listingId, p.title, imp, clk, cart, buy, (buy * p.price).toFixed(2), week.to]));
  }
  return { sqp: sqp.join("\n"), scp: scp.join("\n") };
}

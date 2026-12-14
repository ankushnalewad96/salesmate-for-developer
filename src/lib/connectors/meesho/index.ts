/**
 * Meesho has no public seller API. Sellers export the Orders report and the
 * Inventory report from the Supplier Panel as CSV; this adapter reads them.
 */
import { addDays } from "../../dates";
import type { DateRange, Product, ProposedAction, SalesDaily } from "../../types";
import { parseFlexibleDate, parseRecords, pick, toNumber } from "../csv";
import type { ReportSource } from "../report-source";
import { simulated, type MarketplaceConnector } from "../types";

const ORDER = {
  status: ["reason for credit entry", "order status", "status", "sub order status"],
  id: ["sub order no", "sub order id", "order id", "order no"],
  date: ["order date", "order created date", "created date", "date"],
  sku: ["sku", "supplier sku", "product sku"],
  name: ["product name", "product"],
  qty: ["quantity", "qty"],
  price: ["supplier discounted price*", "supplier listed price*", "selling price*", "price*", "order value*"],
};
const INV = {
  sku: ["sku", "supplier sku", "product sku"],
  name: ["product name", "catalog name", "product"],
  stock: ["current stock", "stock", "inventory", "available stock", "quantity"],
  price: ["price*", "selling price*", "supplier price*"],
  id: ["catalog id", "product id", "style id"],
};

export interface MeeshoOptions {
  /** Meesho charges 0% commission but sellers pay shipping/penalties; per-unit default */
  defaultFulfilmentFee?: number;
}

export function parseMeeshoOrders(csv: string): (Omit<SalesDaily, "sessions"> & { orderId: string; name: string })[] {
  const out: (Omit<SalesDaily, "sessions"> & { orderId: string; name: string })[] = [];
  for (const r of parseRecords(csv)) {
    const date = parseFlexibleDate(pick(r, ORDER.date));
    const sku = pick(r, ORDER.sku);
    if (!date || !sku) continue;
    const status = (pick(r, ORDER.status) ?? "").toUpperCase();
    if (status.includes("CANCEL")) continue;
    const qty = toNumber(pick(r, ORDER.qty)) || 1;
    // Supplier price columns are per unit.
    const revenue = toNumber(pick(r, ORDER.price)) * qty;
    const returned = status.includes("RETURN") || status.includes("RTO");
    out.push({ date, marketplace: "meesho", sku, orders: 1, units: qty, revenue, returns: returned ? qty : 0, orderId: pick(r, ORDER.id) ?? "", name: pick(r, ORDER.name) ?? sku });
  }
  return out;
}

export function parseMeeshoInventory(csv: string): { sku: string; name: string; stock: number; price: number; id: string }[] {
  return parseRecords(csv)
    .map((r) => ({ sku: pick(r, INV.sku) ?? "", name: pick(r, INV.name) ?? "", stock: toNumber(pick(r, INV.stock)), price: toNumber(pick(r, INV.price)), id: pick(r, INV.id) ?? "" }))
    .filter((r) => r.sku);
}

export class MeeshoConnector implements MarketplaceConnector {
  id = "meesho" as const;
  name = "Meesho";
  currency = "INR" as const;
  capabilities = { sales: true, inventory: true, ads: false, adWrites: false, buyBox: false };
  constructor(
    private reports: ReportSource,
    private opts: MeeshoOptions = {},
  ) {}

  mode() {
    return "live" as const;
  }

  private ordersCache?: Promise<ReturnType<typeof parseMeeshoOrders>>;
  private allOrders() {
    this.ordersCache ??= this.reports.list("meesho_orders").then((files) => {
      // De-duplicate sub-orders across overlapping exports (latest file wins).
      const byId = new Map<string, ReturnType<typeof parseMeeshoOrders>[number]>();
      let anon = 0;
      for (const f of files) for (const o of parseMeeshoOrders(f.content)) byId.set(o.orderId || `anon-${anon++}`, o);
      return Array.from(byId.values());
    });
    return this.ordersCache;
  }

  async getSales(range: DateRange): Promise<SalesDaily[]> {
    const by = new Map<string, SalesDaily>();
    for (const o of await this.allOrders()) {
      if (o.date < range.from || o.date > range.to) continue;
      const key = `${o.date}|${o.sku}`;
      const a = by.get(key) ?? { date: o.date, marketplace: "meesho" as const, sku: o.sku, orders: 0, units: 0, revenue: 0, returns: 0, sessions: 0 };
      a.orders += o.orders;
      a.units += o.units;
      a.revenue += o.revenue;
      a.returns += o.returns;
      by.set(key, a);
    }
    return Array.from(by.values());
  }

  async getProducts(): Promise<Product[]> {
    const files = await this.reports.list("meesho_inventory");
    const inv = new Map<string, ReturnType<typeof parseMeeshoInventory>[number]>();
    for (const f of files) for (const r of parseMeeshoInventory(f.content)) inv.set(r.sku, r);
    const orders = await this.allOrders();
    const end = addDays(new Date().toISOString().slice(0, 10), -1);
    const recent = orders.filter((o) => o.date >= addDays(end, -89));
    const priceOf = new Map<string, number>();
    const nameOf = new Map<string, string>();
    for (const o of recent) {
      if (o.units) priceOf.set(o.sku, o.revenue / o.units);
      nameOf.set(o.sku, o.name);
    }
    const skus = new Set([...inv.keys(), ...priceOf.keys()]);
    return Array.from(skus).map((sku) => {
      const i = inv.get(sku);
      return {
        marketplace: "meesho",
        sku,
        listingId: i?.id || sku,
        title: i?.name || nameOf.get(sku) || sku,
        category: "",
        price: i?.price || priceOf.get(sku) || 0,
        cogs: 0,
        referralFeePct: 0,
        fulfilmentFee: this.opts.defaultFulfilmentFee ?? 50,
        stock: i?.stock ?? 0,
        inboundStock: 0,
        buyBoxPct: null,
        rank: null,
      };
    });
  }

  async getCampaigns() {
    return { campaigns: [], keywords: [] };
  }
  async getAdPerformance() {
    return [];
  }
  async applyActions(actions: ProposedAction[]) {
    return simulated(actions, "Meesho has no ads API");
  }
}

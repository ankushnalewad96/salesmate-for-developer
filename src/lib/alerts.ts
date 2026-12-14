import { delta, kpisByMarketplace, productRows } from "./kpi";
import type { Dataset, MarketplaceId } from "./types";

export type Severity = "critical" | "serious" | "warning";

export interface Alert {
  id: string;
  severity: Severity;
  marketplace: MarketplaceId;
  title: string;
  detail: string;
}

const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, serious: 1, warning: 2 };

/** Monitors inventory, Buy Box, ACoS and sales against the previous equal period. */
export function buildAlerts(current: Dataset, previous: Dataset): Alert[] {
  const alerts: Alert[] = [];
  for (const row of productRows(current)) {
    const { product: p, daysOfCover } = row;
    if (daysOfCover != null && daysOfCover < 14) {
      alerts.push({
        id: `stock:${p.marketplace}:${p.sku}`,
        severity: daysOfCover < 7 ? "critical" : "serious",
        marketplace: p.marketplace,
        title: `${p.sku} runs out in ${daysOfCover.toFixed(0)} days`,
        detail: `${p.stock} units on hand, ${p.inboundStock} inbound, selling ${row.avgDailyUnits.toFixed(1)}/day. Reorder now.`,
      });
    }
    if (p.buyBoxPct != null && p.buyBoxPct < 0.8) {
      alerts.push({
        id: `buybox:${p.marketplace}:${p.sku}`,
        severity: "serious",
        marketplace: p.marketplace,
        title: `${p.sku} holds the Buy Box only ${(p.buyBoxPct * 100).toFixed(0)}% of the time`,
        detail: "Another seller is winning the Buy Box. Check price, shipping speed and stock.",
      });
    }
  }
  const prevBy = new Map(kpisByMarketplace(previous).map((x) => [x.marketplace, x.kpis]));
  for (const { marketplace, kpis } of kpisByMarketplace(current)) {
    const prev = prevBy.get(marketplace);
    if (!prev) continue;
    const salesChange = delta(kpis.revenue, prev.revenue);
    if (salesChange != null && salesChange < -0.15) {
      alerts.push({ id: `sales:${marketplace}`, severity: salesChange < -0.3 ? "critical" : "warning", marketplace, title: `Sales down ${(-salesChange * 100).toFixed(0)}% vs previous period`, detail: "Check listing status, stock and Buy Box on top SKUs." });
    }
    const acosChange = delta(kpis.acos, prev.acos);
    if (acosChange != null && acosChange > 0.2) {
      alerts.push({ id: `acos:${marketplace}`, severity: "warning", marketplace, title: `ACoS up ${(acosChange * 100).toFixed(0)}% vs previous period`, detail: "Review bids and search terms; the bid and negation rules can fix most of this." });
    }
  }
  return alerts.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}


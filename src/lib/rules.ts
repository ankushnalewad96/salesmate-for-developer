/**
 * Automation rule engine. A rule is evaluated against a Dataset and returns the
 * list of changes it would make (a preview). Nothing is changed until the
 * actions are explicitly applied through a connector, and every applied
 * action is written to the action log.
 */
import { adMetrics, groupAds, productRows, ratio } from "./kpi";
import type { Dataset, MarketplaceId, ProposedAction } from "./types";

export type RuleType =
  | "target_acos_bids"
  | "pause_wasted_spend"
  | "harvest_search_terms"
  | "negate_search_terms"
  | "budget_boost"
  | "inventory_guard"
  | "campaign_status"
  | "revive_keywords"
  | "budget_pacing"
  | "protect_winners";

export interface RuleBase {
  id: string;
  name: string;
  enabled: boolean;
  marketplaces: MarketplaceId[];
}

export type Rule =
  | (RuleBase & { type: "target_acos_bids"; params: { targetAcos: number; minClicks: number; maxChangePct: number; minBid: number; maxBid: number } })
  | (RuleBase & { type: "pause_wasted_spend"; params: { minSpend: number; maxOrders: number } })
  | (RuleBase & { type: "harvest_search_terms"; params: { minOrders: number; maxAcos: number; bidMultiplier: number } })
  | (RuleBase & { type: "negate_search_terms"; params: { minClicks: number; maxOrders: number } })
  | (RuleBase & { type: "budget_boost"; params: { utilisation: number; maxAcos: number; increasePct: number; maxBudget: number } })
  | (RuleBase & { type: "inventory_guard"; params: { minDaysOfCover: number } })
  | (RuleBase & { type: "campaign_status"; params: { maxAcos: number; minSpend: number; recoverAcos: number; minOrders: number } })
  | (RuleBase & { type: "revive_keywords"; params: { minOrders: number; maxAcos: number; quietDays: number; increasePct: number; maxBid: number } })
  | (RuleBase & { type: "budget_pacing"; params: { utilisation: number; maxAcos: number; decreasePct: number; minBudget: number } })
  | (RuleBase & { type: "protect_winners"; params: { minOrders: number } });

export const RULE_DESCRIPTIONS: Record<RuleType, string> = {
  target_acos_bids: "Move each keyword's bid toward the target ACoS, capped per run.",
  pause_wasted_spend: "Pause keywords that spent more than a threshold without enough orders.",
  harvest_search_terms: "Promote converting customer search terms to their own exact-match keyword.",
  negate_search_terms: "Add non-converting search terms as negative exact keywords.",
  budget_boost: "Raise budgets of profitable campaigns that keep running out of budget.",
  inventory_guard: "Pause ads for SKUs about to go out of stock, so spend isn't wasted.",
  campaign_status: "Pause campaigns whose ACoS goes over your limit, and switch paused campaigns back on once their ACoS recovers.",
  revive_keywords: "Raise bids on keywords that went quiet but converted well earlier in the period.",
  budget_pacing: "Lower budgets of campaigns that burn through their budget at a high ACoS.",
  protect_winners: "Whitelist: search terms and keywords with enough orders are never paused or negated by other rules.",
};

export const DEFAULT_RULES: Rule[] = [
  { id: "r-bids", name: "Bid to 25% ACoS", type: "target_acos_bids", enabled: true, marketplaces: ["amazon", "flipkart"], params: { targetAcos: 0.25, minClicks: 15, maxChangePct: 0.2, minBid: 2, maxBid: 60 } },
  { id: "r-waste", name: "Pause keywords bleeding spend", type: "pause_wasted_spend", enabled: true, marketplaces: ["amazon", "flipkart"], params: { minSpend: 1500, maxOrders: 0 } },
  { id: "r-harvest", name: "Harvest winning search terms", type: "harvest_search_terms", enabled: true, marketplaces: ["amazon", "flipkart"], params: { minOrders: 5, maxAcos: 0.25, bidMultiplier: 1.1 } },
  { id: "r-negate", name: "Negate zero-order search terms", type: "negate_search_terms", enabled: true, marketplaces: ["amazon", "flipkart"], params: { minClicks: 20, maxOrders: 0 } },
  { id: "r-budget", name: "Boost budget-capped winners", type: "budget_boost", enabled: true, marketplaces: ["amazon", "flipkart"], params: { utilisation: 0.9, maxAcos: 0.25, increasePct: 0.2, maxBudget: 5000 } },
  { id: "r-stock", name: "Pause ads when stock is low", type: "inventory_guard", enabled: true, marketplaces: ["amazon", "flipkart"], params: { minDaysOfCover: 7 } },
  { id: "r-status", name: "Pause campaigns over 50% ACoS", type: "campaign_status", enabled: true, marketplaces: ["amazon", "flipkart"], params: { maxAcos: 0.5, minSpend: 3000, recoverAcos: 0.3, minOrders: 3 } },
  { id: "r-revive", name: "Revive quiet converters", type: "revive_keywords", enabled: true, marketplaces: ["amazon", "flipkart"], params: { minOrders: 2, maxAcos: 0.3, quietDays: 3, increasePct: 0.15, maxBid: 60 } },
  { id: "r-pacing", name: "Slow down expensive budgets", type: "budget_pacing", enabled: true, marketplaces: ["amazon", "flipkart"], params: { utilisation: 0.9, maxAcos: 0.4, decreasePct: 0.2, minBudget: 200 } },
  { id: "r-protect", name: "Protect converting search terms", type: "protect_winners", enabled: true, marketplaces: ["amazon", "flipkart"], params: { minOrders: 2 } },
];

/** Search terms and keywords that a whitelist rule shields from pausing and negation ("marketplace|text", lower case). */
export function protectedTerms(rules: Rule[], d: Dataset): Set<string> {
  const out = new Set<string>();
  for (const r of rules) {
    if (r.type !== "protect_winners" || !r.enabled) continue;
    const ads = d.ads.filter((a) => r.marketplaces.includes(a.marketplace));
    const kwText = new Map(d.keywords.map((k) => [k.id, k.text]));
    for (const [key, m] of groupAds(ads, (a) => `${a.marketplace}|${(a.searchTerm || kwText.get(a.keywordId) || "").toLowerCase()}`)) if (m.adOrders >= r.params.minOrders) out.add(key);
    for (const [id, m] of groupAds(ads, (a) => a.keywordId)) {
      const k = d.keywords.find((x) => x.id === id);
      if (k && m.adOrders >= r.params.minOrders) out.add(`${k.marketplace}|${k.text.toLowerCase()}`);
    }
  }
  return out;
}

const pct = (n: number | null) => (n == null ? "n/a" : `${(n * 100).toFixed(1)}%`);
const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const round2 = (n: number) => Math.round(n * 100) / 100;

export function evaluateRule(rule: Rule, d: Dataset, protect: Set<string> = new Set()): ProposedAction[] {
  if (!rule.enabled) return [];
  const isProtected = (mp: MarketplaceId, text: string) => protect.has(`${mp}|${text.toLowerCase()}`);
  const inScope = <T extends { marketplace: MarketplaceId }>(x: T) => rule.marketplaces.includes(x.marketplace);
  const ads = d.ads.filter(inScope);
  const keywords = d.keywords.filter(inScope).filter((k) => k.state === "enabled");
  const campaigns = d.campaigns.filter(inScope).filter((c) => c.state === "enabled");
  const base = { ruleId: rule.id };

  switch (rule.type) {
    case "target_acos_bids": {
      const { targetAcos, minClicks, maxChangePct, minBid, maxBid } = rule.params;
      const byKw = groupAds(ads, (r) => r.keywordId);
      const out: ProposedAction[] = [];
      for (const kw of keywords) {
        const m = byKw.get(kw.id);
        if (!m || m.clicks < minClicks) continue;
        // No sales yet: step the bid down by the max change.
        const factor = m.acos == null ? 1 - maxChangePct : Math.min(1 + maxChangePct, Math.max(1 - maxChangePct, targetAcos / m.acos));
        const newBid = round2(Math.min(maxBid, Math.max(minBid, kw.bid * factor)));
        if (Math.abs(newBid - kw.bid) < 0.25) continue;
        out.push({
          ...base,
          marketplace: kw.marketplace,
          entityType: "keyword",
          entityId: kw.id,
          entityName: `${kw.text} [${kw.matchType}]`,
          action: "set_bid",
          from: kw.bid,
          to: newBid,
          reason: `ACoS ${pct(m.acos)} vs target ${pct(targetAcos)} on ${m.clicks} clicks`,
        });
      }
      return out;
    }

    case "pause_wasted_spend": {
      const { minSpend, maxOrders } = rule.params;
      const byKw = groupAds(ads, (r) => r.keywordId);
      return keywords.flatMap((kw) => {
        const m = byKw.get(kw.id);
        if (!m || m.spend < minSpend || m.adOrders > maxOrders || isProtected(kw.marketplace, kw.text)) return [];
        return [{ ...base, marketplace: kw.marketplace, entityType: "keyword" as const, entityId: kw.id, entityName: `${kw.text} [${kw.matchType}]`, action: "pause" as const, from: "enabled", to: "paused", reason: `${inr(m.spend)} spent, ${m.adOrders} orders` }];
      });
    }

    case "harvest_search_terms": {
      const { minOrders, maxAcos, bidMultiplier } = rule.params;
      const existing = new Set(keywords.filter((k) => k.matchType === "exact").map((k) => `${k.marketplace}:${k.text.toLowerCase()}`));
      const byTerm = groupAds(ads, (r) => `${r.marketplace}|${r.searchTerm}`);
      const skuOf = new Map<string, string>();
      for (const r of ads) if (r.adOrders > 0 && !skuOf.has(`${r.marketplace}|${r.searchTerm}`)) skuOf.set(`${r.marketplace}|${r.searchTerm}`, r.sku);
      const out: ProposedAction[] = [];
      for (const [key, m] of byTerm) {
        const [mp, term] = key.split("|") as [MarketplaceId, string];
        if (existing.has(`${mp}:${term.toLowerCase()}`)) continue;
        if (m.adOrders < minOrders || m.acos == null || m.acos > maxAcos) continue;
        out.push({ ...base, marketplace: mp, entityType: "new_keyword", entityId: `${mp}:${term}`, entityName: term, sku: skuOf.get(key), action: "create_keyword", from: null, to: round2((m.cpc ?? 0) * bidMultiplier), reason: `${m.adOrders} orders at ${pct(m.acos)} ACoS; create exact-match keyword` });
      }
      return out.sort((a, b) => Number(b.to) - Number(a.to));
    }

    case "negate_search_terms": {
      const { minClicks, maxOrders } = rule.params;
      const byTerm = groupAds(ads, (r) => `${r.marketplace}|${r.campaignId}|${r.searchTerm}`);
      const out: ProposedAction[] = [];
      for (const [key, m] of byTerm) {
        const [mp, campaignId, term] = key.split("|") as [MarketplaceId, string, string];
        if (m.clicks < minClicks || m.adOrders > maxOrders || isProtected(mp, term)) continue;
        const kwExact = keywords.some((k) => k.campaignId === campaignId && k.matchType === "exact" && k.text === term);
        if (kwExact) continue; // handled by pause_wasted_spend instead
        out.push({ ...base, marketplace: mp, entityType: "negative_keyword", entityId: `${campaignId}:${term}`, entityName: `"${term}" in ${campaignId}`, action: "add_negative", from: null, to: "negative exact", reason: `${m.clicks} clicks, ${inr(m.spend)} spent, ${m.adOrders} orders` });
      }
      return out;
    }

    case "budget_boost": {
      const { utilisation, maxAcos, increasePct, maxBudget } = rule.params;
      const days = new Set(ads.map((a) => a.date)).size || 1;
      return campaigns.flatMap((c) => {
        const m = adMetrics(ads.filter((a) => a.campaignId === c.id));
        const used = ratio(m.spend / days, c.dailyBudget) ?? 0;
        if (used < utilisation || m.acos == null || m.acos > maxAcos) return [];
        const to = Math.min(maxBudget, Math.round((c.dailyBudget * (1 + increasePct)) / 50) * 50);
        if (to <= c.dailyBudget) return [];
        return [{ ...base, marketplace: c.marketplace, entityType: "campaign" as const, entityId: c.id, entityName: c.name, action: "set_budget" as const, from: c.dailyBudget, to, reason: `Using ${pct(used)} of budget at ${pct(m.acos)} ACoS` }];
      });
    }

    case "inventory_guard": {
      const { minDaysOfCover } = rule.params;
      const low = productRows({ ...d, products: d.products.filter(inScope) }).filter((r) => r.daysOfCover != null && r.daysOfCover < minDaysOfCover && r.product.inboundStock === 0);
      return low.flatMap((r) =>
        campaigns
          .filter((c) => c.marketplace === r.product.marketplace && c.skus.includes(r.product.sku))
          .map((c) => ({ ...base, marketplace: c.marketplace, entityType: "campaign" as const, entityId: c.id, entityName: c.name, action: "pause" as const, from: "enabled", to: "paused", reason: `${r.product.sku}: ${r.daysOfCover!.toFixed(1)} days of stock left, nothing inbound` })),
      );
    }

    case "campaign_status": {
      const { maxAcos, minSpend, recoverAcos, minOrders } = rule.params;
      const all = d.campaigns.filter(inScope);
      const byCamp = groupAds(ads, (r) => r.campaignId);
      return all.flatMap((c): ProposedAction[] => {
        const m = byCamp.get(c.id);
        if (!m) return [];
        if (c.state === "enabled" && m.spend >= minSpend && (m.acos == null || m.acos > maxAcos)) {
          return [{ ...base, marketplace: c.marketplace, entityType: "campaign" as const, entityId: c.id, entityName: c.name, action: "pause" as const, from: "enabled", to: "paused", reason: `ACoS ${pct(m.acos)} over the ${pct(maxAcos)} limit on ${inr(m.spend)} spend` }];
        }
        if (c.state === "paused" && m.acos != null && m.acos <= recoverAcos && m.adOrders >= minOrders) {
          return [{ ...base, marketplace: c.marketplace, entityType: "campaign" as const, entityId: c.id, entityName: c.name, action: "enable" as const, from: "paused", to: "enabled", reason: `Recovered: ${m.adOrders} orders at ${pct(m.acos)} ACoS` }];
        }
        return [];
      });
    }

    case "revive_keywords": {
      const { minOrders, maxAcos, quietDays, increasePct, maxBid } = rule.params;
      const dates = Array.from(new Set(ads.map((a) => a.date))).sort();
      if (dates.length <= quietDays) return [];
      const cutoff = dates[dates.length - quietDays];
      const before = groupAds(ads.filter((a) => a.date < cutoff), (r) => r.keywordId);
      const recent = groupAds(ads.filter((a) => a.date >= cutoff), (r) => r.keywordId);
      return keywords.flatMap((kw) => {
        const m = before.get(kw.id);
        const now = recent.get(kw.id);
        if (!m || m.adOrders < minOrders || m.acos == null || m.acos > maxAcos) return [];
        const expectedClicks = (m.clicks / Math.max(1, dates.length - quietDays)) * quietDays;
        if ((now?.clicks ?? 0) > expectedClicks * 0.3) return [];
        const to = round2(Math.min(maxBid, kw.bid * (1 + increasePct)));
        if (to <= kw.bid) return [];
        return [{ ...base, marketplace: kw.marketplace, entityType: "keyword" as const, entityId: kw.id, entityName: `${kw.text} [${kw.matchType}]`, action: "set_bid" as const, from: kw.bid, to, reason: `${m.adOrders} orders at ${pct(m.acos)} ACoS, but only ${now?.clicks ?? 0} clicks in the last ${quietDays} days` }];
      });
    }

    case "budget_pacing": {
      const { utilisation, maxAcos, decreasePct, minBudget } = rule.params;
      const days = new Set(ads.map((a) => a.date)).size || 1;
      return campaigns.flatMap((c) => {
        const m = adMetrics(ads.filter((a) => a.campaignId === c.id));
        const used = ratio(m.spend / days, c.dailyBudget) ?? 0;
        if (used < utilisation || (m.acos != null && m.acos <= maxAcos)) return [];
        const to = Math.max(minBudget, Math.round((c.dailyBudget * (1 - decreasePct)) / 50) * 50);
        if (to >= c.dailyBudget) return [];
        return [{ ...base, marketplace: c.marketplace, entityType: "campaign" as const, entityId: c.id, entityName: c.name, action: "set_budget" as const, from: c.dailyBudget, to, reason: `Using ${pct(used)} of budget at ${pct(m.acos)} ACoS` }];
      });
    }

    case "protect_winners":
      // Changes nothing itself; other rules skip the terms it protects.
      return [];
  }
}

export function evaluateAll(rules: Rule[], d: Dataset): { rule: Rule; actions: ProposedAction[] }[] {
  const protect = protectedTerms(rules, d);
  return rules.map((rule) => ({ rule, actions: evaluateRule(rule, d, protect) }));
}

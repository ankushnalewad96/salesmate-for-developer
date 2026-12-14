/**
 * Plans and what they include. Prices are in rupees per month (GST extra).
 * Change them here; the payment provider's plan is created to match on first checkout.
 */
export type PlanId = "starter" | "growth" | "agency";
export type Feature = "autoRules" | "export" | "multiWorkspace";

export interface Plan {
  id: PlanId;
  name: string;
  priceInr: number;
  tagline: string;
  /** Seller workspaces (an agency's clients) */
  workspaces: number;
  /** Connected marketplace accounts across all workspaces */
  stores: number;
  /** People with access, across all workspaces */
  seats: number;
  /** AI assistant questions per month, across all workspaces */
  aiQuestions: number;
  features: Record<Feature, boolean>;
  highlights: string[];
}

export const PLANS: Record<PlanId, Plan> = {
  starter: {
    id: "starter",
    name: "Starter",
    priceInr: 1999,
    tagline: "One brand on one or two marketplaces",
    workspaces: 1,
    stores: 2,
    seats: 2,
    aiQuestions: 100,
    features: { autoRules: false, export: true, multiWorkspace: false },
    highlights: ["Sales, ads and profit dashboards", "AI assistant: 100 questions a month", "Campaign and search-term reports", "Rule suggestions you apply in one click", "Stock and ACoS alerts"],
  },
  growth: {
    id: "growth",
    name: "Growth",
    priceInr: 4999,
    tagline: "Brands selling on Amazon, Flipkart and Meesho",
    workspaces: 3,
    stores: 9,
    seats: 5,
    aiQuestions: 500,
    features: { autoRules: true, export: true, multiWorkspace: true },
    highlights: ["Everything in Starter", "AI assistant: 500 questions a month", "Automatic bid, budget and negative-keyword rules", "Team roles: admin, member, viewer"],
  },
  agency: {
    id: "agency",
    name: "Agency",
    priceInr: 14999,
    tagline: "Agencies managing many seller accounts",
    workspaces: 25,
    stores: 75,
    seats: 25,
    aiQuestions: 2000,
    features: { autoRules: true, export: true, multiWorkspace: true },
    highlights: ["Everything in Growth", "AI assistant: 2,000 questions a month", "Client overview across all accounts", "Priority support"],
  },
};

export const PLAN_LIST = [PLANS.starter, PLANS.growth, PLANS.agency];
export const TRIAL_DAYS = 14;
/** The trial includes the Growth plan */
export const TRIAL_PLAN = PLANS.growth;
/** Days of access after a failed renewal before the account is locked */
export const GRACE_DAYS = 3;

export const isPlanId = (v: unknown): v is PlanId => v === "starter" || v === "growth" || v === "agency";

/**
 * Plans and what they include. Prices are in rupees per month (GST extra).
 * Change them here; the payment provider's plan is created to match on first checkout.
 */
export type PlanId = "free" | "starter" | "growth" | "agency";
export type Feature = "autoRules" | "export" | "multiWorkspace" | "api" | "whiteLabel" | "emailReports";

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
  free: {
    id: "free",
    name: "Free",
    priceInr: 0,
    tagline: "One marketplace account, forever free",
    workspaces: 1,
    stores: 1,
    seats: 1,
    aiQuestions: 20,
    features: { autoRules: false, export: false, multiWorkspace: false, api: false, whiteLabel: false, emailReports: false },
    highlights: ["Sales, ads and profit dashboards", "Every report, on screen", "Rule suggestions you apply by hand"],
  },
  starter: {
    id: "starter",
    name: "Starter",
    priceInr: 1999,
    tagline: "One brand on one or two marketplaces",
    workspaces: 1,
    stores: 2,
    seats: 2,
    aiQuestions: 100,
    features: { autoRules: false, export: true, multiWorkspace: false, api: false, whiteLabel: false, emailReports: true },
    highlights: ["Sales, ads and profit dashboards", "Campaign and search-term reports", "Rule suggestions you apply in one click", "Stock and ACoS alerts", "Weekly or monthly email reports"],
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
    features: { autoRules: true, export: true, multiWorkspace: true, api: true, whiteLabel: false, emailReports: true },
    highlights: ["Everything in Starter", "Automatic bid, budget and negative-keyword rules", "Team roles: owner, admin, manager, analyst", "REST API and MCP access for your own tools"],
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
    features: { autoRules: true, export: true, multiWorkspace: true, api: true, whiteLabel: true, emailReports: true },
    highlights: ["Everything in Growth", "Client overview across all accounts", "Read-only client logins for your brands", "White-label: your agency name, logo and colour", "Priority support"],
  },
};

/** Paid plans, in order. The Free plan is listed separately because it needs no checkout. */
export const PLAN_LIST = [PLANS.starter, PLANS.growth, PLANS.agency];
export const FREE_PLAN = PLANS.free;
export const TRIAL_DAYS = 14;
/** The trial includes the Growth plan */
export const TRIAL_PLAN = PLANS.growth;
/** Days of access after a failed renewal before the account is locked */
export const GRACE_DAYS = 3;

/** A paid plan id (one that goes through checkout). */
export const isPlanId = (v: unknown): v is Exclude<PlanId, "free"> => v === "starter" || v === "growth" || v === "agency";

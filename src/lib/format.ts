export const inr = (n: number | null, compact = false): string => {
  if (n == null) return "n/a";
  if (compact && Math.abs(n) >= 1e5) {
    return Math.abs(n) >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : `₹${(n / 1e5).toFixed(2)} L`;
  }
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
};
export const inr2 = (n: number | null) => (n == null ? "n/a" : `₹${n.toFixed(2)}`);
export const pct = (n: number | null, digits = 1) => (n == null ? "n/a" : `${(n * 100).toFixed(digits)}%`);
export const num = (n: number | null) => (n == null ? "n/a" : Math.round(n).toLocaleString("en-IN"));
export const x2 = (n: number | null) => (n == null ? "n/a" : `${n.toFixed(2)}x`);
export const signedPct = (n: number | null) => (n == null ? "" : `${n >= 0 ? "+" : "−"}${Math.abs(n * 100).toFixed(1)}%`);

export const MARKETPLACE_LABEL = { amazon: "Amazon", flipkart: "Flipkart", meesho: "Meesho" } as const;

export type ValueKind = "money" | "money2" | "pct" | "x" | "count";
const inrShortK = (n: number) => (Math.abs(n) >= 1e5 ? `₹${(n / 1e5).toFixed(1)}L` : Math.abs(n) >= 1e3 ? `₹${(n / 1e3).toFixed(0)}k` : `₹${Math.round(n)}`);

/** Formats a metric value by kind; usable from server and client components. */
export const fmtKind = (v: number | null | undefined, kind: ValueKind, short = false): string => {
  if (v == null || Number.isNaN(v)) return "n/a";
  switch (kind) {
    case "money":
      return short ? inrShortK(v) : `₹${Math.round(v).toLocaleString("en-IN")}`;
    case "money2":
      return `₹${v.toFixed(2)}`;
    case "pct":
      return `${(v * 100).toFixed(1)}%`;
    case "x":
      return `${v.toFixed(2)}x`;
    default:
      return short && v >= 1000 ? `${(v / 1000).toFixed(v >= 1e4 ? 0 : 1)}k` : Math.round(v).toLocaleString("en-IN");
  }
};

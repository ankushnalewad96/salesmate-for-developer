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

import { NextResponse, type NextRequest } from "next/server";
import { loadDataset } from "@/lib/data";
import { parseFilters } from "@/lib/filters";
import { DEFAULT_RULES, evaluateAll } from "@/lib/rules";

/** GET /api/rules/preview?mp=amazon&days=30 — what every rule would change, without changing anything. */
export async function GET(req: NextRequest) {
  const f = parseFilters(Object.fromEntries(req.nextUrl.searchParams));
  const d = await loadDataset(f.range, f.marketplaces);
  return NextResponse.json({ range: f.range, rules: evaluateAll(DEFAULT_RULES, d) });
}

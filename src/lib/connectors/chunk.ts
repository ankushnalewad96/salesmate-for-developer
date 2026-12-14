import { addDays } from "../dates";
import type { DateRange } from "../types";

/** Splits a range into consecutive windows of at most `days` days (APIs cap report ranges). */
export function chunkRange(range: DateRange, days: number): DateRange[] {
  const out: DateRange[] = [];
  for (let from = range.from; from <= range.to; from = addDays(from, days)) {
    const to = addDays(from, days - 1);
    out.push({ from, to: to < range.to ? to : range.to });
  }
  return out;
}

/** Runs async tasks with limited concurrency, preserving order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return out;
}

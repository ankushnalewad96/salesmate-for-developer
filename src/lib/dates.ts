import type { DateRange } from "./types";

const DAY_MS = 86_400_000;

export function toISODate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function parseISODate(s: string): Date {
  return new Date(`${s}T00:00:00Z`);
}

export function addDays(s: string, n: number): string {
  return toISODate(new Date(parseISODate(s).getTime() + n * DAY_MS));
}

export function today(): string {
  return toISODate(new Date());
}

export function daysBetween(range: DateRange): number {
  return Math.round((parseISODate(range.to).getTime() - parseISODate(range.from).getTime()) / DAY_MS) + 1;
}

export function eachDay(range: DateRange): string[] {
  const out: string[] = [];
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Last N days ending yesterday (today's data is usually incomplete on marketplaces). */
export function lastNDays(n: number, end = addDays(today(), -1)): DateRange {
  return { from: addDays(end, -(n - 1)), to: end };
}

/** The equally long period immediately before `range`, for period-over-period deltas. */
export function previousPeriod(range: DateRange): DateRange {
  const n = daysBetween(range);
  return { from: addDays(range.from, -n), to: addDays(range.from, -1) };
}

export function inRange(date: string, range: DateRange): boolean {
  return date >= range.from && date <= range.to;
}

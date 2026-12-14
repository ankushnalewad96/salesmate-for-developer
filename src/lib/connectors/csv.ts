/** Minimal RFC 4180 CSV/TSV parser plus helpers for marketplace report exports. */
export function parseDelimited(text: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v !== "")) rows.push(row);
  return rows;
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Parses into objects keyed by normalised header ("Ad Spend (INR)" -> "ad spend inr"). */
export function parseRecords(text: string, delimiter?: string): Record<string, string>[] {
  const d = delimiter ?? (text.split("\n", 1)[0].includes("\t") ? "\t" : ",");
  const [header, ...rows] = parseDelimited(text, d);
  if (!header) return [];
  const keys = header.map(norm);
  return rows.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}

/** First non-empty value among header aliases (normalised, prefix match allowed with a trailing *). */
export function pick(rec: Record<string, string>, aliases: string[]): string | undefined {
  for (const a of aliases) {
    if (a.endsWith("*")) {
      const p = a.slice(0, -1);
      const k = Object.keys(rec).find((key) => key.startsWith(p) && rec[key] !== "");
      if (k) return rec[k];
    } else if (rec[a] != null && rec[a] !== "") return rec[a];
  }
  return undefined;
}

export function toNumber(v: string | undefined): number {
  if (v == null) return 0;
  const n = Number(v.replace(/[₹,%\s]|INR|Rs\.?/gi, ""));
  return Number.isFinite(n) ? n : 0;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Report exports use many date styles. Returns YYYY-MM-DD or null.
 * Day-first is assumed for ambiguous numeric dates (Indian convention).
 */
export function parseFlexibleDate(v: string | undefined): string | null {
  if (!v) return null;
  const s = v.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  m = s.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s,]+(\d{4})/);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${pad(MONTHS[m[2].toLowerCase()])}-${pad(+m[1])}`;
  m = s.match(/^([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[3]}-${pad(MONTHS[m[1].toLowerCase()])}-${pad(+m[2])}`;
  return null;
}

/** Converts an ISO timestamp to the calendar date in a given UTC offset (IST = +330 min). */
export function localDate(iso: string, offsetMinutes = 330): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso.slice(0, 10);
  return new Date(t + offsetMinutes * 60_000).toISOString().slice(0, 10);
}

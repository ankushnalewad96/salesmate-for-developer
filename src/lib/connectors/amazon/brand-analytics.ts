/**
 * Amazon Brand Analytics downloads (Brand Registry sellers):
 * - Search Query Performance (SQP): for each search query, the whole market's
 *   impressions → clicks → cart adds → purchases next to your brand's (or ASIN's) share.
 * - Search Catalog Performance (SCP): the same funnel for each of your ASINs, from search.
 *
 * Seller Central puts a one-line preamble above the header, e.g.
 *   Brand=["Aviya"],Reporting Range=["Weekly"],Select week=["Week 49 | 2026-11-30 - 2026-12-06 2026"]
 * We strip it on upload and keep the period it names as the file's meta.
 */
import { addDays } from "../../dates";
import { parseFlexibleDate, parseRecords, pick, toNumber } from "../csv";

export interface BrandAnalyticsMeta {
  from?: string;
  to?: string;
  /** e.g. Brand=Aviya or ASIN=B0… */
  scope?: string;
  /** Weekly, Monthly or Quarterly */
  period?: string;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const pad = (n: number) => String(n).padStart(2, "0");
const lastOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Splits off the Brand Analytics preamble line. Content without one is returned unchanged. */
export function stripPreamble(content: string): { content: string; meta: BrandAnalyticsMeta } {
  const text = content.replace(/^﻿/, "");
  const nl = text.search(/\r?\n/);
  const first = nl < 0 ? text : text.slice(0, nl);
  if (!/=\s*\[/.test(first)) return { content, meta: {} };
  const rest = nl < 0 ? "" : text.slice(nl).replace(/^\r?\n/, "");
  const meta: BrandAnalyticsMeta = {};
  const pairs = Array.from(first.replace(/""/g, '"').matchAll(/([A-Za-z][A-Za-z ]*?)\s*=\s*\[\s*"?([^\]"]*)"?\s*\]/g), (m) => [m[1].trim().toLowerCase(), m[2].trim()] as const);
  for (const [k, v] of pairs) {
    if (k === "brand") meta.scope = `Brand: ${v}`;
    else if (k.startsWith("asin")) meta.scope = `ASIN: ${v}`;
    else if (k === "reporting range") meta.period = v;
  }
  const dates = first.match(/\d{4}-\d{2}-\d{2}/g);
  if (dates?.length) {
    meta.from = dates[0];
    meta.to = dates[dates.length - 1];
  } else {
    // Monthly: Select month=["December | 2026"]; Quarterly: Select quarter=["Q4 | 2026"]
    for (const [k, v] of pairs) {
      const year = Number(v.match(/\d{4}/)?.[0]);
      if (!year) continue;
      const mi = MONTHS.findIndex((m) => v.toLowerCase().startsWith(m));
      if (k.includes("month") && mi >= 0) {
        meta.from = `${year}-${pad(mi + 1)}-01`;
        meta.to = `${year}-${pad(mi + 1)}-${pad(lastOfMonth(year, mi + 1))}`;
      }
      const q = Number(v.match(/Q([1-4])/i)?.[1]);
      if (k.includes("quarter") && q) {
        meta.from = `${year}-${pad(q * 3 - 2)}-01`;
        meta.to = `${year}-${pad(q * 3)}-${pad(lastOfMonth(year, q * 3))}`;
      }
    }
  }
  return { content: rest, meta };
}

/** Period from the "Reporting Date" column (the period's last day) when there was no preamble. */
export function periodFromReportingDate(content: string, period = "Weekly"): BrandAnalyticsMeta {
  const rec = parseRecords(content)[0];
  const to = rec ? parseFlexibleDate(pick(rec, ["reporting date", "date"])) : null;
  if (!to) return {};
  const p = period.toLowerCase();
  const from = p.startsWith("month") ? `${to.slice(0, 7)}-01` : p.startsWith("quarter") ? addDays(to, -90) : addDays(to, -6);
  return { from, to };
}

export const isSqpHeader = (keys: Set<string>) => keys.has("search query") && Array.from(keys).some((k) => k.startsWith("impressions "));
export const isScpHeader = (keys: Set<string>) => keys.has("asin") && Array.from(keys).some((k) => k.startsWith("impressions ")) && Array.from(keys).some((k) => k.startsWith("purchases "));

export interface FunnelStage {
  /** whole market (SQP) */
  total: number;
  /** your brand or ASIN */
  brand: number;
}

export interface SqpRow {
  query: string;
  score: number;
  volume: number;
  impressions: FunnelStage;
  clicks: FunnelStage;
  cartAdds: FunnelStage;
  purchases: FunnelStage;
}

const stage = (r: Record<string, string>, s: string): FunnelStage => ({
  total: toNumber(pick(r, [`${s} total count`, `${s} total`])),
  brand: toNumber(pick(r, [`${s} brand count`, `${s} asin count`])),
});

export function parseSqp(content: string): SqpRow[] {
  return parseRecords(stripPreamble(content).content)
    .map((r) => ({
      query: (pick(r, ["search query"]) ?? "").trim(),
      score: toNumber(pick(r, ["search query score"])),
      volume: toNumber(pick(r, ["search query volume"])),
      impressions: stage(r, "impressions"),
      clicks: stage(r, "clicks"),
      cartAdds: stage(r, "cart adds"),
      purchases: stage(r, "purchases"),
    }))
    .filter((r) => r.query);
}

export interface ScpRow {
  asin: string;
  title: string;
  impressions: number;
  clicks: number;
  cartAdds: number;
  purchases: number;
  /** sales from search traffic */
  sales: number;
}

export function parseScp(content: string): ScpRow[] {
  return parseRecords(stripPreamble(content).content)
    .map((r) => ({
      asin: (pick(r, ["asin"]) ?? "").trim(),
      title: pick(r, ["product title", "product name", "title", "item name"]) ?? "",
      impressions: toNumber(pick(r, ["impressions impressions", "impressions count", "impressions total count", "impressions"])),
      clicks: toNumber(pick(r, ["clicks clicks", "clicks count", "clicks total count", "clicks"])),
      cartAdds: toNumber(pick(r, ["cart adds cart adds", "cart adds count", "cart adds total count", "cart adds"])),
      purchases: toNumber(pick(r, ["purchases purchases", "purchases count", "purchases total count", "purchases"])),
      sales: toNumber(pick(r, ["purchases search traffic sales", "search traffic sales", "purchases sales"])),
    }))
    .filter((r) => r.asin);
}

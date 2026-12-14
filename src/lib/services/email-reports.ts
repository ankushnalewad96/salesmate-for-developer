import { and, eq } from "drizzle-orm";
import { addDays, lastNDays, previousPeriod, today } from "../dates";
import type { DB } from "../db";
import { reportSchedules, workspaces } from "../db/schema";
import { inr, num, pct, signedPct, MARKETPLACE_LABEL } from "../format";
import { computeKpis, delta, type Kpis } from "../kpi";
import { campaignReport } from "../reports";
import { recommendations } from "./automation";
import { entitlementsForWorkspace } from "./billing";
import { brandForWorkspace } from "./branding";
import { loadWorkspaceDataset } from "./dataset";

export type Frequency = "weekly" | "monthly";
export type ReportSchedule = typeof reportSchedules.$inferSelect;
const PERIOD_DAYS: Record<Frequency, number> = { weekly: 7, monthly: 30 };
const DAY = 86_400_000;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const emailConfigured = () => !!process.env.RESEND_API_KEY;

export interface PerformanceReport {
  subject: string;
  html: string;
  text: string;
  range: { from: string; to: string };
}

/** A self-contained HTML performance summary (used for email and the printable report page). */
export async function buildReport(db: DB, workspaceId: string, frequency: Frequency): Promise<PerformanceReport> {
  const [w] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId));
  const brand = await brandForWorkspace(db, workspaceId);
  const range = lastNDays(PERIOD_DAYS[frequency]);
  const prevRange = previousPeriod(range);
  const [cur, prev] = await Promise.all([loadWorkspaceDataset(db, workspaceId, range), loadWorkspaceDataset(db, workspaceId, prevRange)]);
  const k = computeKpis(cur);
  const p = computeKpis(prev);
  const camps = campaignReport(cur, prev).slice(0, 5);
  const recs = (await recommendations(db, workspaceId).catch(() => [])).slice(0, 5);
  const accent = brand.color ?? "#1b64be";

  const rows: [string, (x: Kpis) => number | null, (n: number | null) => string, boolean][] = [
    ["Revenue", (x) => x.revenue, (n) => inr(n), true],
    ["Orders", (x) => x.orders, num, true],
    ["Ad spend", (x) => x.adSpend, (n) => inr(n), false],
    ["Ad sales", (x) => x.adSales, (n) => inr(n), true],
    ["ACoS", (x) => x.acos, (n) => pct(n), false],
    ["TACoS", (x) => x.tacos, (n) => pct(n), false],
    ["ROAS", (x) => x.roas, (n) => (n == null ? "n/a" : `${n.toFixed(2)}x`), true],
    ["Net profit", (x) => x.netProfit, (n) => inr(n), true],
  ];
  const label = frequency === "weekly" ? "Weekly" : "Monthly";
  const title = `${label} performance: ${w?.name ?? "your store"}`;
  const td = "padding:6px 10px;border-bottom:1px solid #e5e7eb;";
  const kpiHtml = rows
    .map(([name, get, fmt, upGood]) => {
      const d = delta(get(k), get(p));
      const good = d == null || d === 0 ? null : (d > 0) === upGood;
      return `<tr><td style="${td}">${name}</td><td style="${td}text-align:right"><b>${fmt(get(k))}</b></td><td style="${td}text-align:right;color:${good == null ? "#6b7280" : good ? "#047857" : "#b91c1c"}">${d == null ? "" : signedPct(d)}</td><td style="${td}text-align:right;color:#6b7280">${fmt(get(p))}</td></tr>`;
    })
    .join("");
  const campHtml = camps.length
    ? camps.map((c) => `<tr><td style="${td}">${esc(c.c.name)} <span style="color:#6b7280">(${MARKETPLACE_LABEL[c.c.marketplace]})</span></td><td style="${td}text-align:right">${inr(c.m.spend)}</td><td style="${td}text-align:right">${inr(c.m.adSales)}</td><td style="${td}text-align:right">${pct(c.m.acos)}</td></tr>`).join("")
    : `<tr><td style="${td}" colspan="4">No ad campaigns in this period.</td></tr>`;
  const recHtml = recs.length ? `<ol>${recs.map((r) => `<li>${esc(r.summary)} <span style="color:#6b7280">(about ${inr(r.impact)} a month)</span></li>`).join("")}</ol>` : "<p>No changes recommended right now.</p>";
  const html = `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#111827;max-width:680px;margin:0 auto;padding:16px">
<div style="border-bottom:3px solid ${accent};padding-bottom:8px;margin-bottom:16px">${brand.logoUrl ? `<img src="${esc(brand.logoUrl)}" alt="" style="max-height:36px;vertical-align:middle;margin-right:8px">` : ""}<b style="font-size:18px">${esc(brand.name)}</b></div>
<h1 style="font-size:20px;margin:0 0 4px">${esc(title)}</h1>
<p style="color:#6b7280;margin:0 0 16px">${range.from} to ${range.to}, compared with ${prevRange.from} to ${prevRange.to}</p>
<table style="border-collapse:collapse;width:100%"><thead><tr><th style="${td}text-align:left">KPI</th><th style="${td}text-align:right">This period</th><th style="${td}text-align:right">Change</th><th style="${td}text-align:right">Previous</th></tr></thead><tbody>${kpiHtml}</tbody></table>
<h2 style="font-size:16px;margin-top:24px">Top campaigns by spend</h2>
<table style="border-collapse:collapse;width:100%"><thead><tr><th style="${td}text-align:left">Campaign</th><th style="${td}text-align:right">Spend</th><th style="${td}text-align:right">Ad sales</th><th style="${td}text-align:right">ACoS</th></tr></thead><tbody>${campHtml}</tbody></table>
<h2 style="font-size:16px;margin-top:24px">Top recommendations</h2>${recHtml}
<p style="color:#6b7280;font-size:12px;margin-top:24px">Sent by ${esc(brand.name)}${brand.supportEmail ? `. Questions? ${esc(brand.supportEmail)}` : ""}.</p>
</body></html>`;
  const text = [title, `${range.from} to ${range.to}`, "", ...rows.map(([name, get, fmt]) => `${name}: ${fmt(get(k))} (previous ${fmt(get(p))})`), "", "Top recommendations:", ...recs.map((r, i) => `${i + 1}. ${r.summary}`)].join("\n");
  return { subject: title, html, text, range };
}

export async function sendEmail(to: string[], subject: string, html: string, text: string, fetchImpl: typeof fetch = fetch) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("Email isn't set up on this server. Add RESEND_API_KEY (and REPORT_FROM_EMAIL) in the server settings.");
  const res = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.REPORT_FROM_EMAIL || "Reports <onboarding@resend.dev>", to, subject, html, text }),
  });
  if (!res.ok) throw new Error(`Email provider error ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function parseRecipients(raw: string) {
  const list = Array.from(new Set(raw.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean)));
  if (!list.length) throw new Error("Add at least one email address");
  const bad = list.find((e) => !EMAIL.test(e));
  if (bad) throw new Error(`“${bad}” isn't a valid email`);
  if (list.length > 20) throw new Error("Up to 20 recipients per schedule");
  return list;
}

export async function listSchedules(db: DB, workspaceId: string) {
  return db.select().from(reportSchedules).where(eq(reportSchedules.workspaceId, workspaceId));
}

export async function saveSchedule(db: DB, workspaceId: string, userId: string, frequency: Frequency, recipients: string) {
  const list = parseRecipients(recipients);
  if (!(await entitlementsForWorkspace(db, workspaceId)).plan.features.emailReports) throw new Error("Email reports are part of the paid plans");
  const existing = (await listSchedules(db, workspaceId)).find((s) => s.frequency === frequency);
  if (existing) await db.update(reportSchedules).set({ recipients: list }).where(eq(reportSchedules.id, existing.id));
  else await db.insert(reportSchedules).values({ workspaceId, frequency, recipients: list, createdBy: userId });
}

export async function deleteSchedule(db: DB, workspaceId: string, id: string) {
  await db.delete(reportSchedules).where(and(eq(reportSchedules.id, id), eq(reportSchedules.workspaceId, workspaceId)));
}

export async function sendScheduleNow(db: DB, s: ReportSchedule, fetchImpl?: typeof fetch) {
  try {
    const r = await buildReport(db, s.workspaceId, s.frequency);
    await sendEmail(s.recipients, r.subject, r.html, r.text, fetchImpl);
    await db.update(reportSchedules).set({ lastSentAt: new Date(), lastError: null }).where(eq(reportSchedules.id, s.id));
  } catch (e) {
    await db.update(reportSchedules).set({ lastError: (e as Error).message.slice(0, 300) }).where(eq(reportSchedules.id, s.id));
    throw e;
  }
}

/** Sends every schedule that is due (weekly: 7 days since the last send, monthly: 30). Called by the scheduled tick. */
export async function sendDueReports(db: DB, { budgetMs = 30_000, fetchImpl }: { budgetMs?: number; fetchImpl?: typeof fetch } = {}) {
  if (!emailConfigured()) return 0;
  const started = Date.now();
  let sent = 0;
  for (const s of await db.select().from(reportSchedules)) {
    if (Date.now() - started > budgetMs) break;
    const every = PERIOD_DAYS[s.frequency] * DAY - 3_600_000; // an hour of slack so cron jitter doesn't skip a cycle
    if (s.lastSentAt && Date.now() - s.lastSentAt.getTime() < every) continue;
    const ent = await entitlementsForWorkspace(db, s.workspaceId);
    if (!ent.active || !ent.plan.features.emailReports) continue;
    await sendScheduleNow(db, s, fetchImpl).then(() => sent++, () => undefined);
  }
  return sent;
}

export const nextSend = (s: ReportSchedule) => (s.lastSentAt ? addDays(s.lastSentAt.toISOString().slice(0, 10), PERIOD_DAYS[s.frequency]) : today());

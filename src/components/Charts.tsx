"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DailyPoint } from "@/lib/kpi";
import { fmtKind, type ValueKind } from "@/lib/format";

const inrShort = (n: number) => (n >= 1e5 ? `₹${(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `₹${(n / 1e3).toFixed(0)}k` : `₹${Math.round(n)}`);
const inrFull = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const day = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

const axis = { stroke: "var(--text-secondary)", fontSize: 11, tickLine: false, axisLine: false } as const;
const tooltipStyle = { contentStyle: { background: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }, labelStyle: { color: "var(--text-primary)" }, itemStyle: { color: "var(--text-primary)" } };

/** Total sales split into organic and ad-attributed, stacked so the top line is total revenue. */
export function SalesCompositionChart({ data }: { data: DailyPoint[] }) {
  return (
    <>
      <div className="legend">
        <span><i style={{ background: "var(--series-1)" }} />Organic sales</span>
        <span><i style={{ background: "var(--series-2)" }} />Ad sales</span>
      </div>
      <ResponsiveContainer width="100%" height={260}>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--grid)" vertical={false} />
          <XAxis dataKey="date" tickFormatter={day} {...axis} minTickGap={24} />
          <YAxis tickFormatter={inrShort} {...axis} width={56} />
          <Tooltip {...tooltipStyle} labelFormatter={(l) => day(String(l))} formatter={(v, name) => [inrFull(Number(v)), name]} />
          <Area isAnimationActive={false} type="monotone" dataKey="organicSales" name="Organic sales" stackId="s" stroke="var(--series-1)" strokeWidth={2} fill="var(--series-1)" fillOpacity={0.25} />
          <Area isAnimationActive={false} type="monotone" dataKey="adSales" name="Ad sales" stackId="s" stroke="var(--series-2)" strokeWidth={2} fill="var(--series-2)" fillOpacity={0.3} />
        </AreaChart>
      </ResponsiveContainer>
    </>
  );
}

export function SpendChart({ data }: { data: DailyPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="var(--grid)" vertical={false} />
        <XAxis dataKey="date" tickFormatter={day} {...axis} minTickGap={24} />
        <YAxis tickFormatter={inrShort} {...axis} width={56} />
        <Tooltip
          {...tooltipStyle}
          cursor={{ fill: "var(--surface-2)" }}
          labelFormatter={(l) => day(String(l))}
          formatter={(v, _n, item) => {
            const p = item.payload as DailyPoint;
            return [`${inrFull(Number(v))} (ACoS ${p.acos == null ? "n/a" : (p.acos * 100).toFixed(1) + "%"})`, "Ad spend"];
          }}
        />
        <Bar isAnimationActive={false} dataKey="spend" name="Ad spend" fill="var(--series-1)" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

// ---------- report charts ----------

const periodLabel = (s: string, g: "D" | "W" | "M") =>
  g === "M" ? new Date(`${s}T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" }) : g === "W" ? `w/c ${day(s)}` : day(s);

export const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)"];

/** One metric over time. */
export function TrendChart({ data, metric, label, kind, granularity }: { data: Record<string, unknown>[]; metric: string; label: string; kind: ValueKind; granularity: "D" | "W" | "M" }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="var(--grid)" vertical={false} />
        <XAxis dataKey="period" tickFormatter={(s) => periodLabel(String(s), granularity)} {...axis} minTickGap={24} />
        <YAxis tickFormatter={(v) => fmtKind(Number(v), kind, true)} {...axis} width={60} />
        <Tooltip {...tooltipStyle} labelFormatter={(l) => periodLabel(String(l), granularity)} formatter={(v) => [fmtKind(v == null ? null : Number(v), kind), label]} />
        <Line isAnimationActive={false} type="monotone" dataKey={metric} name={label} stroke="var(--series-1)" strokeWidth={2} dot={data.length <= 31 ? { r: 3 } : false} activeDot={{ r: 5 }} connectNulls />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Up to five entities' metric over time, with a legend. */
export function MultiTrendChart({ data, series, kind, granularity }: { data: Record<string, unknown>[]; series: { key: string; label: string }[]; kind: ValueKind; granularity: "D" | "W" | "M" }) {
  return (
    <>
      <div className="legend">
        {series.map((s, i) => (
          <span key={s.key}><i style={{ background: SERIES[i] }} />{s.label}</span>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--grid)" vertical={false} />
          <XAxis dataKey="period" tickFormatter={(s) => periodLabel(String(s), granularity)} {...axis} minTickGap={24} />
          <YAxis tickFormatter={(v) => fmtKind(Number(v), kind, true)} {...axis} width={60} />
          <Tooltip {...tooltipStyle} labelFormatter={(l) => periodLabel(String(l), granularity)} formatter={(v, name) => [fmtKind(v == null ? null : Number(v), kind), name]} />
          {series.map((s, i) => (
            <Line key={s.key} isAnimationActive={false} type="monotone" dataKey={s.key} name={s.label} stroke={SERIES[i]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} connectNulls />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </>
  );
}

/** Top items: ad sales next to ad spend, horizontal bars. */
export function TopBarsChart({ data }: { data: { label: string; adSales: number; spend: number }[] }) {
  const height = Math.max(160, data.length * 34 + 40);
  return (
    <>
      <div className="legend">
        <span><i style={{ background: "var(--series-1)" }} />Ad sales</span>
        <span><i style={{ background: "var(--series-2)" }} />Ad spend</span>
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }} barGap={2}>
          <CartesianGrid stroke="var(--grid)" horizontal={false} />
          <XAxis type="number" tickFormatter={inrShort} {...axis} />
          <YAxis type="category" dataKey="label" width={170} {...axis} tickFormatter={(s: string) => (s.length > 26 ? `${s.slice(0, 25)}…` : s)} />
          <Tooltip {...tooltipStyle} cursor={{ fill: "var(--surface-2)" }} formatter={(v, name) => [inrFull(Number(v)), name]} />
          <Bar isAnimationActive={false} dataKey="adSales" name="Ad sales" fill="var(--series-1)" radius={[0, 4, 4, 0]} barSize={10} />
          <Bar isAnimationActive={false} dataKey="spend" name="Ad spend" fill="var(--series-2)" radius={[0, 4, 4, 0]} barSize={10} />
        </BarChart>
      </ResponsiveContainer>
    </>
  );
}

/** Sales per period split into ad-attributed and organic (stacked bars). */
export function SalesSplitChart({ data, granularity }: { data: { period: string; adSales: number; organic: number }[]; granularity: "D" | "W" | "M" }) {
  return (
    <>
      <div className="legend">
        <span><i style={{ background: "var(--series-1)" }} />Organic sales</span>
        <span><i style={{ background: "var(--series-2)" }} />Ad sales</span>
      </div>
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--grid)" vertical={false} />
          <XAxis dataKey="period" tickFormatter={(s) => periodLabel(String(s), granularity)} {...axis} minTickGap={24} />
          <YAxis tickFormatter={inrShort} {...axis} width={56} />
          <Tooltip {...tooltipStyle} cursor={{ fill: "var(--surface-2)" }} labelFormatter={(l) => periodLabel(String(l), granularity)} formatter={(v, name) => [inrFull(Number(v)), name]} />
          <Bar isAnimationActive={false} dataKey="organic" name="Organic sales" stackId="s" fill="var(--series-1)" />
          <Bar isAnimationActive={false} dataKey="adSales" name="Ad sales" stackId="s" fill="var(--series-2)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </>
  );
}

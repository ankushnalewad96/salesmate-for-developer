"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DailyPoint } from "@/lib/kpi";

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

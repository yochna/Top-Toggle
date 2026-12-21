"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/** Single-series charts in the brand green (validated for contrast on white). */
const SERIES = "#16A36A";
const GRID = "#E6EBE7";
const AXIS = "#718078";

const compact = (n: number) => (Math.abs(n) >= 10000 ? new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(n) : new Intl.NumberFormat("en-IN").format(n));
const rupees = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);

function Tip({ active, payload, label, money, unit }: { active?: boolean; payload?: { value: number }[]; label?: string; money?: boolean; unit: string }) {
  if (!active || !payload?.length) return null;
  const v = payload[0]!.value;
  return (
    <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-sm">
      <div className="text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-semibold tabular text-foreground">{money ? rupees(v) : `${v} ${unit}`}</div>
    </div>
  );
}

export function DailyColumns({ data, valueKey, unit, money, label }: { data: { day: string; [k: string]: number | string | null }[]; valueKey: string; unit: string; money?: boolean; label: string }) {
  const rows = data.map((d) => ({ name: new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d.day}T00:00:00Z`)), value: Number(d[valueKey] ?? 0) }));
  return (
    <div className="h-56 w-full" role="img" aria-label={label}>
      <ResponsiveContainer>
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} stroke={GRID} strokeWidth={1} />
          <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: GRID }} tick={{ fill: AXIS, fontSize: 11 }} interval="preserveStartEnd" minTickGap={24} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 11 }} width={money ? 56 : 32} tickFormatter={(v: number) => (money ? `₹${compact(v)}` : compact(v))} />
          <Tooltip cursor={{ fill: "#F1F4F2" }} content={<Tip money={money} unit={unit} />} />
          <Bar dataKey="value" fill={SERIES} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function HorizontalBars({ data, unit, label }: { data: { name: string; value: number }[]; unit: string; label: string }) {
  const h = Math.max(120, data.length * 36 + 24);
  return (
    <div style={{ height: h }} className="w-full" role="img" aria-label={label}>
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 32, bottom: 0, left: 0 }} barCategoryGap={8}>
          <CartesianGrid horizontal={false} stroke={GRID} strokeWidth={1} />
          <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 11 }} />
          <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} tick={{ fill: "#202B29", fontSize: 12 }} width={140} />
          <Tooltip cursor={{ fill: "#F1F4F2" }} content={<Tip unit={unit} />} />
          <Bar dataKey="value" fill={SERIES} maxBarSize={24} radius={[0, 4, 4, 0]} isAnimationActive={false}
            label={{ position: "right", fill: "#202B29", fontSize: 12 }} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

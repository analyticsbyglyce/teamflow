"use client";
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

const SERIES = "#257de0";
const GRID = "#e5e7eb";
const AXIS = { fontSize: 11, fill: "#666666" };

type TrendPoint = { day: string; label: string; expected: number; completed: number; on_time: number; rate: number | null };

/** Completion rate per day (single series). Tooltip shows numerator / denominator. */
export function CompletionTrend({ data }: { data: TrendPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: GRID }} interval="preserveStartEnd" minTickGap={16} />
        <YAxis domain={[0, 100]} tick={AXIS} tickLine={false} axisLine={false} unit="%" />
        <Tooltip
          cursor={{ stroke: "#94a3b8", strokeDasharray: "3 3" }}
          content={({ active, payload }) => {
            const p = active && payload?.[0]?.payload as TrendPoint | undefined;
            if (!p) return null;
            return (
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
                <p className="font-medium text-slate-900">{p.label}</p>
                <p className="text-slate-600">Completed {p.completed} of {p.expected} expected ({p.rate === null ? "N/A" : `${p.rate.toFixed(0)}%`})</p>
                <p className="text-slate-600">On time: {p.on_time}</p>
              </div>
            );
          }}
        />
        <Line isAnimationActive={false} type="monotone" dataKey="rate" stroke={SERIES} strokeWidth={2} dot={{ r: 3, fill: SERIES, stroke: "#fff", strokeWidth: 2 }} activeDot={{ r: 5 }} connectNulls />
      </LineChart>
    </ResponsiveContainer>
  );
}

type SupRate = { name: string; rate: number | null; completed: number; expected: number };

/** Completion rate by supervisor (single series, horizontal bars). */
export function RateBySupervisor({ data }: { data: SupRate[] }) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(120, data.length * 44)}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 8 }} barCategoryGap={10}>
        <CartesianGrid stroke={GRID} horizontal={false} />
        <XAxis type="number" domain={[0, 100]} tick={AXIS} tickLine={false} axisLine={false} unit="%" />
        <YAxis type="category" dataKey="name" tick={{ ...AXIS, fill: "#191919" }} width={90} tickLine={false} axisLine={false} />
        <Tooltip
          cursor={{ fill: "#f1f5f9" }}
          content={({ active, payload }) => {
            const p = active && payload?.[0]?.payload as SupRate | undefined;
            if (!p) return null;
            return (
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
                <p className="font-medium text-slate-900">{p.name}</p>
                <p className="text-slate-600">{p.rate === null ? "N/A" : `${p.rate.toFixed(1)}%`} ({p.completed} of {p.expected})</p>
              </div>
            );
          }}
        />
        <Bar isAnimationActive={false} dataKey="rate" fill={SERIES} radius={[0, 4, 4, 0]} maxBarSize={18} />
      </BarChart>
    </ResponsiveContainer>
  );
}

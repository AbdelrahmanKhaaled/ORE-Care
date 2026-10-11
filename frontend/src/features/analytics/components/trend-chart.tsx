"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney } from "@/lib/format";
import type { AnalyticsGranularity, AnalyticsTrendPoint } from "../types/analytics.types";
import { formatCompact, formatCount } from "../utils/analytics-format";
import { formatPeriodLabel, formatPeriodTick } from "../utils/analytics-range";

export type TrendMetric = "revenue" | "orders" | "customers";

interface Series {
  key: keyof Omit<AnalyticsTrendPoint, "period">;
  label: string;
  color: string;
  money?: boolean;
}

const SERIES: Record<TrendMetric, Series[]> = {
  revenue: [{ key: "revenue", label: "Revenue", color: "var(--color-chart-1)", money: true }],
  orders: [
    { key: "orders", label: "Placed", color: "var(--color-chart-3)" },
    { key: "completedOrders", label: "Completed", color: "var(--color-chart-1)" },
  ],
  customers: [{ key: "newCustomers", label: "New customers", color: "var(--color-chart-2)" }],
};

const axisTick = { fontSize: 11, fill: "var(--color-muted-foreground)" };

function TrendTooltip({
  active,
  payload,
  granularity,
  series,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: AnalyticsTrendPoint }>;
  granularity: AnalyticsGranularity;
  series: Series[];
}) {
  const point = active ? payload?.[0]?.payload : undefined;
  if (!point) return null;
  return (
    <div className="min-w-40 rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-semibold text-foreground">{formatPeriodLabel(point.period, granularity)}</div>
      <ul className="space-y-0.5">
        {series.map((s) => (
          <li key={s.key} className="flex items-center justify-between gap-4 text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-full" style={{ background: s.color }} aria-hidden="true" />
              {s.label}
            </span>
            <span className="font-semibold tabular-nums text-foreground">
              {s.money ? formatMoney(point[s.key]) : formatCount(point[s.key])}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Loaded through `next/dynamic` so recharts stays out of the initial analytics bundle. */
export default function TrendChart({
  metric,
  points,
  granularity,
}: {
  metric: TrendMetric;
  points: AnalyticsTrendPoint[];
  granularity: AnalyticsGranularity;
}) {
  const series = SERIES[metric];
  const xAxis = (
    <XAxis
      dataKey="period"
      tickFormatter={(period: string) => formatPeriodTick(period, granularity)}
      tickLine={false}
      axisLine={false}
      minTickGap={18}
      tick={axisTick}
    />
  );
  const yAxis = (
    <YAxis
      allowDecimals={metric === "revenue"}
      tickFormatter={(value: number) => formatCompact(value)}
      tickLine={false}
      axisLine={false}
      width={44}
      tick={axisTick}
    />
  );
  const grid = <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />;
  const tooltip = (
    <Tooltip
      cursor={metric === "revenue" ? { stroke: "var(--color-primary)", strokeOpacity: 0.3 } : { fill: "var(--color-muted)", opacity: 0.6 }}
      content={({ active, payload }) => (
        <TrendTooltip
          active={active}
          payload={payload as ReadonlyArray<{ payload?: AnalyticsTrendPoint }> | undefined}
          granularity={granularity}
          series={series}
        />
      )}
    />
  );

  if (metric === "revenue") {
    return (
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="analytics-revenue-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
            </linearGradient>
          </defs>
          {grid}
          {xAxis}
          {yAxis}
          {tooltip}
          <Area
            type="monotone"
            dataKey="revenue"
            name="Revenue"
            stroke="var(--color-chart-1)"
            strokeWidth={2}
            fill="url(#analytics-revenue-fill)"
            activeDot={{ r: 4, strokeWidth: 0 }}
            animationDuration={600}
          />
        </AreaChart>
      </ResponsiveContainer>
    );
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={points} margin={{ top: 10, right: 8, left: 0, bottom: 0 }} barGap={2}>
        {grid}
        {xAxis}
        {yAxis}
        {tooltip}
        {series.length > 1 ? (
          <Legend
            verticalAlign="top"
            align="right"
            height={28}
            iconType="circle"
            iconSize={8}
            formatter={(value: string) => <span className="text-[11px] text-muted-foreground">{value}</span>}
          />
        ) : null}
        {series.map((s) => (
          <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={28} animationDuration={600} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

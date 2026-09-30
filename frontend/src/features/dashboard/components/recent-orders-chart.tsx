"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney } from "@/lib/format";

export interface RecentOrderPoint {
  label: string;
  orderNumber: string;
  amount: number;
}

/** Loaded through `next/dynamic` so recharts stays out of the initial dashboard bundle. */
export default function RecentOrdersChart({ data, currency }: { data: RecentOrderPoint[]; currency: string }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
        <defs>
          <linearGradient id="oreEmeraldFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--color-primary)" stopOpacity={0.28} />
            <stop offset="95%" stopColor="var(--color-primary)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
          interval="preserveStartEnd"
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={48}
          tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
          tickFormatter={(value: number) => (value >= 1000 ? `${Math.round(value / 100) / 10}k` : String(value))}
        />
        <Tooltip
          cursor={{ stroke: "var(--color-primary)", strokeOpacity: 0.25 }}
          content={({ active, payload }) => {
            const point = active ? (payload?.[0]?.payload as RecentOrderPoint | undefined) : undefined;
            if (!point) return null;
            return (
              <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg">
                <div className="font-mono font-semibold text-foreground">{point.orderNumber}</div>
                <div className="mt-0.5 text-muted-foreground">{point.label}</div>
                <div className="mt-1 font-semibold text-primary">{formatMoney(point.amount, currency)}</div>
              </div>
            );
          }}
        />
        <Area
          type="monotone"
          dataKey="amount"
          stroke="var(--color-primary)"
          strokeWidth={2.25}
          fill="url(#oreEmeraldFill)"
          dot={{ r: 3, fill: "var(--color-card)", stroke: "var(--color-primary)", strokeWidth: 2 }}
          activeDot={{ r: 5 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

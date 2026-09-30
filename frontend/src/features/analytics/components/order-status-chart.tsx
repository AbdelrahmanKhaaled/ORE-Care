"use client";

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface StatusPoint {
  status: string;
  label: string;
  count: number;
}

const STATUS_COLORS: Record<string, string> = {
  PENDING: "#F59E0B",
  CONFIRMED: "#0EA5E9",
  PREPARING: "#818CF8",
  READY_FOR_PICKUP: "#C4B5FD",
  OUT_FOR_DELIVERY: "#8B5CF6",
  DELIVERED: "var(--color-primary)",
  PICKED_UP: "#3730A3",
  CANCELLED: "#F43F5E",
};

/** Loaded through `next/dynamic` so recharts stays out of the initial analytics bundle. */
export default function OrderStatusChart({ data }: { data: StatusPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 10, right: 8, left: -16, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          interval={0}
          angle={-30}
          textAnchor="end"
          height={56}
          tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
        />
        <YAxis
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
        />
        <Tooltip
          cursor={{ fill: "var(--color-muted)", opacity: 0.6 }}
          content={({ active, payload }) => {
            const point = active ? (payload?.[0]?.payload as StatusPoint | undefined) : undefined;
            if (!point) return null;
            return (
              <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg">
                <div className="font-semibold text-foreground">{point.label}</div>
                <div className="mt-0.5 text-muted-foreground">
                  <span className="font-semibold text-foreground">{point.count.toLocaleString()}</span> orders
                </div>
              </div>
            );
          }}
        />
        <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={44}>
          {data.map((point) => (
            <Cell key={point.status} fill={STATUS_COLORS[point.status] ?? "var(--color-chart-4)"} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

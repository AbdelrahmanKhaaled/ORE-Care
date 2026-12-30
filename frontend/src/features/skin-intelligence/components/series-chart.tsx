"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const tick = { fontSize: 11, fill: "var(--color-muted-foreground)" };
interface Point { start: string; value: number | null }

/** One series in one colour, so it needs no legend. Loaded only when there is something to draw. */
export default function SeriesChart({ data, name, reversed, labelOf, format }: { data: Point[]; name: string; reversed: boolean; labelOf: (start: string) => string; format: (value: number) => string }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap={2} accessibilityLayer title={name}>
        <CartesianGrid vertical={false} stroke="var(--color-border)" />
        <XAxis dataKey="start" reversed={reversed} tickFormatter={(start: string) => start.slice(5).split("-").reverse().join("/")} tickLine={false} axisLine={false} minTickGap={24} tick={tick} />
        <YAxis orientation={reversed ? "right" : "left"} allowDecimals={false} tickFormatter={format} tickLine={false} axisLine={false} width={44} tick={tick} />
        <Tooltip
          cursor={{ fill: "var(--color-muted)", opacity: 0.6 }}
          content={({ active, payload }) => {
            const point = active ? (payload?.[0]?.payload as Point | undefined) : undefined;
            if (!point || point.value === null) return null;
            return (
              <div dir={reversed ? "rtl" : "ltr"} className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg">
                <p className="text-muted-foreground">{labelOf(point.start)}</p>
                <p className="font-semibold tabular-nums text-foreground">{format(point.value)}</p>
              </div>
            );
          }}
        />
        <Bar dataKey="value" name={name} fill="var(--color-chart-1)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

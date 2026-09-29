"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis } from "recharts";

import { DataCard } from "@/components/shared/data-card";
import { Badge } from "@/components/ui/badge";

const PREVIEW_POINTS = [
  { label: "Mon", value: 0 },
  { label: "Tue", value: 0 },
  { label: "Wed", value: 0 },
  { label: "Thu", value: 0 },
  { label: "Fri", value: 0 },
  { label: "Sat", value: 0 },
  { label: "Sun", value: 0 },
];

/** Chart shell only. Live series arrive with the analytics module. */
export function ChartCard() {
  return (
    <DataCard
      title="Sales"
      description="No live figures yet."
      action={<Badge variant="secondary">Preview</Badge>}
    >
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={PREVIEW_POINTS} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
            <YAxis hide />
            <Area dataKey="value" stroke="var(--chart-1)" fill="var(--chart-1)" fillOpacity={0.12} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </DataCard>
  );
}

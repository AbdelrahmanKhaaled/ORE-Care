"use client";

import * as React from "react";
import { MapPinIcon, MapPinnedIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/errors";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AnalyticsData } from "../types/analytics.types";
import { barWidth, formatCount, formatShare } from "../utils/analytics-format";
import { InfoTip } from "./info-tip";

type LocationStatistics = AnalyticsData["locationStatistics"];

/**
 * Cities ranked by delivery orders; choosing a city shows its areas. Remount with a new `key`
 * when filters change so the first city is selected again.
 */
export function LocationStatisticsCard({ stats, top, isLoading }: { stats?: LocationStatistics; top: number; isLoading: boolean }) {
  const [selectedName, setSelectedName] = React.useState<string | null>(null);
  const cities = stats?.cities ?? [];
  const selected = cities.find((city) => city.name === selectedName) ?? cities[0];
  const maxCityOrders = cities[0]?.orders ?? 0;
  const maxAreaOrders = selected?.areas[0]?.orders ?? 0;

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading
        icon={MapPinnedIcon}
        tone="violet"
        title="Orders by location"
        description={`Cities and areas customers order to · top ${top}`}
        action={
          <div className="flex items-center gap-1.5">
            {!isLoading && stats ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                {formatCount(stats.cityCount)} {stats.cityCount === 1 ? "city" : "cities"} · {formatCount(stats.areaCount)}{" "}
                {stats.areaCount === 1 ? "area" : "areas"}
              </span>
            ) : null}
            <InfoTip label="About orders by location">
              Delivery orders placed in the range, cancelled ones excluded, grouped by the city and area of the delivery
              address. Names typed with different letter case count as one place. Revenue counts delivered orders only.
            </InfoTip>
          </div>
        }
      />

      {isLoading || !stats ? (
        <div className="grid gap-6 lg:grid-cols-2" aria-busy="true" aria-label="Loading orders by location">
          {Array.from({ length: 2 }, (_, col) => (
            <div key={col} className="space-y-3">
              {Array.from({ length: 5 }, (_, row) => (
                <Skeleton key={row} className="h-9 w-full" />
              ))}
            </div>
          ))}
        </div>
      ) : cities.length === 0 || !selected ? (
        <EmptyState
          compact
          icon={MapPinIcon}
          title="No delivery orders in this range"
          description="Cities and areas appear once customers place delivery orders."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <section aria-labelledby="location-cities" className="flex min-w-0 flex-col gap-2">
            <h3 id="location-cities" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Top cities
            </h3>
            <ul className="flex flex-col gap-1">
              {cities.map((city, index) => {
                const isSelected = city.name === selected.name;
                return (
                  <li key={city.name}>
                    <button
                      type="button"
                      onClick={() => setSelectedName(city.name)}
                      aria-pressed={isSelected}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        isSelected ? "border-primary/30 bg-primary/[0.06]" : "border-transparent hover:bg-muted/60",
                      )}
                    >
                      <span
                        className={cn(
                          "inline-flex size-6 shrink-0 items-center justify-center rounded-md font-mono text-[11px]",
                          index < 3 ? "bg-primary/10 font-bold text-primary" : "text-muted-foreground",
                        )}
                      >
                        {index + 1}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <span className="flex items-center justify-between gap-3 text-xs">
                          <span className="truncate font-semibold text-foreground">{city.name}</span>
                          <span className="shrink-0 tabular-nums text-muted-foreground">
                            <span className="font-semibold text-foreground">{formatCount(city.orders)}</span> orders ·{" "}
                            {formatShare(city.orders, stats.totalOrders)}
                          </span>
                        </span>
                        <span className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                          <span
                            className="block h-full rounded-full bg-gradient-to-r from-primary to-[#8B5CF6] transition-[width] duration-700"
                            style={{ width: barWidth(city.orders, maxCityOrders) }}
                          />
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section
            aria-labelledby="location-areas"
            className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/70 bg-muted/20 p-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 id="location-areas" className="text-sm font-semibold text-foreground">
                Areas in {selected.name}
              </h3>
              <span className="text-[11px] text-muted-foreground">
                {formatCount(selected.completedOrders)} delivered ·{" "}
                <span className="font-semibold text-primary">{formatMoney(selected.revenue)}</span>
              </span>
            </div>
            <ul className="space-y-2.5">
              {selected.areas.map((area) => (
                <li key={area.name} className="space-y-1" title={`${area.orders} of ${selected.orders} orders in ${selected.name}`}>
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="truncate font-medium text-foreground">{area.name}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">
                      <span className="font-semibold text-foreground">{formatCount(area.orders)}</span> ·{" "}
                      {formatShare(area.orders, selected.orders)} · {formatMoney(area.revenue)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <div
                      className="h-full rounded-full bg-amber-400 transition-[width] duration-700"
                      style={{ width: barWidth(area.orders, maxAreaOrders) }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </SurfaceCard>
  );
}

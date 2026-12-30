"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/shared/page-header";
import { useCan } from "@/components/shared/can";
import { StatusBadge } from "@/design-system/components/badges";
import { BrandButton } from "@/design-system/components/buttons";
import { SurfaceCard } from "@/design-system/components/cards";
import { FormAlert, LoadError } from "@/features/product-intelligence/components/shared";
import { LanguageToggle, LocalizedArea, useIntelligenceLanguage } from "@/features/product-intelligence/language";
import { errorText } from "@/features/product-intelligence/utils/state";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import { getRecommendationSettings, getRecommendationStatus, refreshRecommendations } from "@/services/api/recommendations.api";
import { RECOMMENDATIONS_COPY } from "../copy";
import { SettingsForm } from "./settings-form";

const keys = adminKeys.recommendations;

export function RecommendationsView() {
  const { t, locale } = useIntelligenceLanguage();
  const copy = RECOMMENDATIONS_COPY[locale];
  const query = useQuery({ queryKey: keys.settings(), queryFn: getRecommendationSettings });
  return (
    <LocalizedArea className="flex flex-col gap-6">
      <PageHeader title={copy.title} description={copy.description} actions={<LanguageToggle />} />
      <StatusCard />
      {query.error && !query.data ? <LoadError error={query.error} onRetry={() => query.refetch()} /> : !query.data ? <p role="status" className="p-6 text-xs text-muted-foreground">{t.common.loading}</p> : <SettingsForm state={query.data} />}
    </LocalizedArea>
  );
}

function StatusCard() {
  const { t, locale, when } = useIntelligenceLanguage();
  const copy = RECOMMENDATIONS_COPY[locale];
  const canUpdate = useCan("skin_operations.manage");
  const client = useQueryClient();
  const query = useQuery({ queryKey: keys.status(), queryFn: getRecommendationStatus });
  const refresh = useMutation({
    mutationFn: refreshRecommendations,
    onSuccess: () => {
      notifySuccess(copy.refreshRequested);
      void client.invalidateQueries({ queryKey: keys.status() });
    },
  });
  if (query.error && !query.data) return <LoadError compact error={query.error} onRetry={() => query.refetch()} />;
  if (!query.data) return <p role="status" className="p-6 text-xs text-muted-foreground">{t.common.loading}</p>;
  const { released, refresh: totals, usage } = query.data;
  const number = (value: number) => value.toLocaleString(locale === "ar" ? "ar-SA" : "en-GB");

  return (
    <SurfaceCard className="flex flex-col gap-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
          {copy.statusTitle}
          <StatusBadge variant={released ? "active" : "draft"}>{released ? copy.released : copy.notReleased}</StatusBadge>
        </h2>
        {canUpdate ? <BrandButton variant="outline" size="sm" isLoading={refresh.isPending} disabled={totals.running} onClick={() => refresh.mutate()}>{copy.refresh}</BrandButton> : null}
      </div>
      {released ? null : <FormAlert tone="info">{copy.notReleasedHint}</FormAlert>}
      {totals.lastError ? <FormAlert tone="warning">{copy.refreshFailed}</FormAlert> : null}
      {refresh.error ? <FormAlert>{errorText(refresh.error, t, locale)}</FormAlert> : null}
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
        <span>{totals.lastRefreshAt ? copy.lastRefresh(when(totals.lastRefreshAt)) : copy.neverRefreshed}</span>
        {totals.running ? <span>{copy.running}</span> : totals.nextRunAt ? <span>{copy.nextRun(when(totals.nextRunAt))}</span> : null}
      </p>
      <details>
        <summary className="cursor-pointer font-medium text-foreground">{copy.usage(usage.days)}</summary>
        <div className="mt-2 overflow-x-auto">
          <table aria-label={copy.usage(usage.days)} className="w-full min-w-[520px] text-start">
            <thead>
              <tr className="text-muted-foreground">{[copy.section, copy.shown, copy.opened, copy.added, copy.bought].map((label) => <th key={label} scope="col" className="p-1.5 text-start">{label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {usage.sections.map((row) => (
                <tr key={row.section}>
                  <th scope="row" className="p-1.5 text-start font-medium">{copy.sections[row.section]}</th>
                  {[row.impressions, row.clicks, row.cartAdds, row.purchases].map((value, index) => <td key={index} className="p-1.5 tabular-nums">{number(value)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">{copy.usageHint(usage.purchaseAttributionDays)}</p>
      </details>
    </SurfaceCard>
  );
}

"use client";

import * as React from "react";
import { CircleCheckIcon, CircleDashedIcon, FilterXIcon } from "lucide-react";
import { Can } from "@/components/shared/can";
import { BrandButton } from "@/design-system/components/buttons";
import { FilterSelect } from "@/design-system/components/inputs";
import type { IntelligenceListFilters, IntelligenceSummary } from "@/types/product-intelligence";
import { LanguageToggle, LocalizedArea, useIntelligenceLanguage } from "../language";
import { BulkEditDialog, MAX_BULK_PRODUCTS } from "./bulk-edit-dialog";
import { ReviewBadge } from "./shared";

export function IntelligenceFilters({ value, onChange }: { value: IntelligenceListFilters; onChange: (value: IntelligenceListFilters) => void }) {
  const { t } = useIntelligenceLanguage();
  const eligibility = { ELIGIBLE: t.eligibility.eligible, NOT_ELIGIBLE: t.eligibility.notEligible };
  const filters: Array<{ key: keyof IntelligenceListFilters; label: string; options: Record<string, string> }> = [
    { key: "careClass", label: t.list.classification, options: t.careClass },
    { key: "completeness", label: t.list.completeness, options: t.list.completenessOptions },
    { key: "reviewStatus", label: t.list.review, options: t.reviewStatus },
    { key: "routineEligibility", label: t.list.routine, options: eligibility },
    { key: "recommendationEligibility", label: t.list.recommendation, options: eligibility },
    { key: "missingField", label: t.list.missing, options: t.missing },
  ];
  return (
    <LocalizedArea>
      <div role="group" aria-label={t.list.filters} className="flex flex-wrap items-center gap-2 sm:gap-3">
        {filters.map(({ key, label, options }) => (
          <FilterSelect
            key={key}
            label={label}
            value={value[key] ?? ""}
            onChange={(event) => onChange({ ...value, [key]: event.target.value || undefined })}
            className="max-w-44"
          >
            <option value="">{t.common.all}</option>
            {Object.entries(options).map(([code, text]) => (
              <option key={code} value={code}>
                {text}
              </option>
            ))}
          </FilterSelect>
        ))}
        {Object.values(value).some(Boolean) ? (
          <BrandButton variant="ghost" size="sm" onClick={() => onChange({})} leftIcon={<FilterXIcon className="size-3.5" aria-hidden="true" />}>
            {t.common.clear}
          </BrandButton>
        ) : null}
        <LanguageToggle />
      </div>
    </LocalizedArea>
  );
}

/** Completeness, review and eligibility are shown as separate facts: a complete product is not necessarily approved. */
export function IntelligenceCell({ summary, isLoading }: { summary: IntelligenceSummary | undefined; isLoading: boolean }) {
  const { t } = useIntelligenceLanguage();
  if (!summary) return <span className="text-[11px] text-muted-foreground">{isLoading ? t.common.loading : t.list.unavailable}</span>;
  const percent = summary.routineCompleteness ?? summary.recommendationCompleteness;
  return (
    <LocalizedArea className="flex w-max flex-col gap-1">
      <ReviewBadge status={summary.reviewStatus} />
      <span className="text-[10px] text-muted-foreground">
        {t.careClass[summary.careClass]}
        {percent !== null ? ` · ${t.eligibility.percent(percent)}` : ""}
      </span>
      <Eligible label={t.eligibility.routine} eligible={summary.routineEligibility.eligible} reasons={summary.routineEligibility.reasons} />
      <Eligible label={t.eligibility.recommendation} eligible={summary.recommendationEligibility.eligible} reasons={summary.recommendationEligibility.reasons} />
    </LocalizedArea>
  );
}

function Eligible({ label, eligible, reasons }: { label: string; eligible: boolean; reasons: string[] }) {
  const { t } = useIntelligenceLanguage();
  const Icon = eligible ? CircleCheckIcon : CircleDashedIcon;
  return (
    <span
      title={reasons.map((code) => t.reasons[code as keyof typeof t.reasons] ?? code).join(" · ") || undefined}
      className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"
    >
      <Icon className={eligible ? "size-3 text-emerald-600 dark:text-emerald-400" : "size-3"} aria-hidden="true" />
      {label}: {eligible ? t.eligibility.eligible : t.eligibility.notEligible}
    </span>
  );
}

export type ProductSelection = ReadonlyMap<string, string>;

/** Adds or removes products, never going past what one bulk change can hold. */
export function toggleSelection(selection: ProductSelection, products: Array<{ id: string; name: string }>, selected: boolean): ProductSelection {
  const next = new Map(selection);
  for (const { id, name } of products) {
    if (!selected) next.delete(id);
    else if (next.has(id) || next.size < MAX_BULK_PRODUCTS) next.set(id, name);
  }
  return next;
}

export function SelectionBar({ selection, onClear }: { selection: ProductSelection; onClear: () => void }) {
  const { t } = useIntelligenceLanguage();
  /** Frozen when the dialog opens, so refreshing the list behind it cannot change what is being edited. */
  const [editing, setEditing] = React.useState<Array<{ id: string; name: string }> | null>(null);
  if (selection.size === 0 && !editing) return null;
  return (
    <Can permission="products.update">
      <LocalizedArea className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-xs">
        <span role="status" className="font-semibold text-foreground">{t.list.selection(selection.size)}</span>
        <span className="text-muted-foreground">{t.list.limit(MAX_BULK_PRODUCTS)}</span>
        <span className="ms-auto flex gap-2">
          <BrandButton variant="outline" size="sm" onClick={onClear}>{t.list.clearSelection}</BrandButton>
          <BrandButton size="sm" onClick={() => setEditing([...selection].map(([id, name]) => ({ id, name })))}>{t.list.bulkEdit}</BrandButton>
        </span>
      </LocalizedArea>
      {editing ? <BulkEditDialog products={editing} onClose={() => setEditing(null)} onApplied={onClear} /> : null}
    </Can>
  );
}

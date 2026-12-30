"use client";

import * as React from "react";
import Link from "next/link";
import { FilterXIcon } from "lucide-react";
import { useCan } from "@/components/shared/can";
import { StatusBadge } from "@/design-system/components/badges";
import { BrandButton } from "@/design-system/components/buttons";
import { FilterSelect, SearchInput } from "@/design-system/components/inputs";
import { useBrands } from "@/features/brands/hooks/use-brands";
import { useCategories } from "@/features/categories/hooks/use-categories";
import { MAX_BULK_PRODUCTS } from "@/features/product-intelligence/components/bulk-edit-dialog";
import { SelectionBar, toggleSelection, type ProductSelection } from "@/features/product-intelligence/components/product-list";
import { Pager, ReviewBadge } from "@/features/product-intelligence/components/shared";
import { useIntelligenceOptions, useIntelligenceSummaries } from "@/features/product-intelligence/hooks/use-product-intelligence";
import { useProducts } from "@/features/products/hooks/use-products";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { IntelligenceListFilters, IntelligenceSummary } from "@/types/product-intelligence";
import { DataTable, ExportButton, Loaded, useIntelligenceCopy } from "./shared";

const PAGE_SIZE = 20;
export type WorkFilters = IntelligenceListFilters & { search?: string; brandId?: string; categoryId?: string };

/** `fixed`: what the list itself decides, and is therefore not offered as a filter. */
export function WorkFilterBar({ value, fixed = [], onChange }: { value: WorkFilters; fixed?: Array<keyof WorkFilters>; onChange: (value: WorkFilters) => void }) {
  const { copy, t, nameOf } = useIntelligenceCopy();
  const text = copy.readiness;
  const options = useIntelligenceOptions();
  const brands = useBrands({ limit: 100 });
  const categories = useCategories({ limit: 100 });
  const eligibility = { ELIGIBLE: t.eligibility.eligible, NOT_ELIGIBLE: t.eligibility.notEligible };
  const named = (items: Array<{ id: string; name?: string; nameEn?: string | null; nameAr?: string | null }> | undefined) => Object.fromEntries((items ?? []).map((item) => [item.id, nameOf(item)]));
  const filters: Array<{ key: keyof WorkFilters; label: string; options: Record<string, string> }> = [
    { key: "categoryId", label: text.category, options: named(categories.data?.items) },
    { key: "brandId", label: text.brand, options: named(brands.data?.items) },
    { key: "careClass", label: t.list.classification, options: t.careClass },
    { key: "skinTypeId", label: text.skinType, options: named(options.data?.skinTypes) },
    { key: "routineStepId", label: text.step, options: named(options.data?.routineSteps) },
    { key: "reviewStatus", label: t.list.review, options: t.reviewStatus },
    { key: "completeness", label: t.list.completeness, options: t.list.completenessOptions },
    { key: "missingField", label: t.list.missing, options: t.missing },
    { key: "excludedBecause", label: text.because, options: text.exclusions },
    { key: "routineEligibility", label: t.list.routine, options: eligibility },
    { key: "recommendationEligibility", label: t.list.recommendation, options: eligibility },
  ];
  return (
    <div role="group" aria-label={t.list.filters} className="flex flex-wrap items-center gap-2">
      <SearchInput value={value.search ?? ""} onChange={(search) => onChange({ ...value, search })} placeholder={text.search} aria-label={text.search} maxLength={100} wrapperClassName="w-full sm:w-72" />
      {filters.filter(({ key }) => !fixed.includes(key)).map(({ key, label, options: choices }) => (
        <FilterSelect key={key} label={label} value={value[key] ?? ""} onChange={(event) => onChange({ ...value, [key]: event.target.value || undefined })} className="max-w-44">
          <option value="">{text.all}</option>
          {Object.entries(choices).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </FilterSelect>
      ))}
      {Object.entries(value).some(([key, set]) => set && !fixed.includes(key as keyof WorkFilters)) ? <BrandButton variant="ghost" size="sm" onClick={() => onChange({})} leftIcon={<FilterXIcon className="size-3.5" aria-hidden="true" />}>{text.clear}</BrandButton> : null}
    </div>
  );
}

/** Products with what is missing and why they are left out. Each row opens the product where it can be completed and reviewed. Give it a `key` when the list becomes another one. */
export function ProductWorkList({ filters, emptyText }: { filters: WorkFilters; emptyText: string }) {
  const { copy, t, nameOf, number } = useIntelligenceCopy();
  const text = copy.readiness;
  const canUpdate = useCan("products.update");
  const [page, setPage] = React.useState(1);
  const [selection, setSelection] = React.useState<ProductSelection>(new Map());
  const search = useDebouncedValue(filters.search?.trim() ?? "");
  const applied = Object.fromEntries(Object.entries({ ...filters, search }).filter(([, value]) => value));
  const query = useProducts({ page, limit: PAGE_SIZE, ...applied });
  const products = query.data?.items ?? [];
  const summaries = useIntelligenceSummaries(products.map((product) => product.id));
  const byId = new Map(summaries.data?.map((summary) => [summary.productId, summary]));

  return (
    <div className="flex flex-col gap-4">
      <SelectionBar selection={selection} onClear={() => setSelection(new Map())} />
      <Loaded query={query}>
        {({ items, pagination }) => (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p role="status" className="text-muted-foreground">{text.found(number(pagination.total))}</p>
              <ExportButton report="catalogue" query={applied} />
            </div>
            <DataTable
              label={text.listTitle}
              minWidth="min-w-[820px]"
              empty={emptyText}
              head={[text.product, text.status, text.missing, text.reasons]}
              rows={items.map((product) => {
                const summary = byId.get(product.id);
                const name = nameOf(product);
                return {
                  key: product.id,
                  cells: [
                    <span key="name" className="flex items-start gap-2">
                      {canUpdate ? (
                        <input
                          type="checkbox"
                          className="mt-0.5 size-4 accent-primary"
                          aria-label={t.list.select(name)}
                          checked={selection.has(product.id)}
                          disabled={!selection.has(product.id) && selection.size >= MAX_BULK_PRODUCTS}
                          onChange={(event) => setSelection((current) => toggleSelection(current, [{ id: product.id, name }], event.target.checked))}
                        />
                      ) : null}
                      <span className="flex flex-col gap-0.5">
                        <Link href={`/products/${product.id}?tab=intelligence`} aria-label={text.openProduct(name)} className="font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><bdi>{name}</bdi></Link>
                        <bdi className="font-normal text-muted-foreground">{product.sku ?? ""}</bdi>
                      </span>
                    </span>,
                    ...(summary ? facts(summary) : [summaries.isPending ? t.common.loading : t.list.unavailable, "", ""]),
                  ],
                };
              })}
            />
            <Pager page={pagination.page} totalPages={pagination.totalPages} onChange={setPage} />
          </>
        )}
      </Loaded>
    </div>
  );

  function facts(summary: IntelligenceSummary): React.ReactNode[] {
    const reasons = [
      ...summary.routineEligibility.reasons.map((code) => `${t.list.routine}: ${t.reasons[code]}`),
      ...summary.recommendationEligibility.reasons.map((code) => `${t.list.recommendation}: ${t.reasons[code]}`),
    ];
    return [
      <span key="status" className="flex flex-col items-start gap-1">
        <ReviewBadge status={summary.reviewStatus} />
        <span className="text-muted-foreground">{t.careClass[summary.careClass]}</span>
        {summary.approvalWithdrawnBy ? <StatusBadge variant="pending">{copy.approvals.withdrawn[summary.approvalWithdrawnBy]}</StatusBadge> : null}
        {summary.reviewStatus === "NEEDS_REVISION" && summary.reviewNote ? <span className="max-w-60">{copy.approvals.note}: <bdi>{summary.reviewNote}</bdi></span> : null}
      </span>,
      summary.missingFields.length === 0 ? <span key="missing" className="text-muted-foreground">{text.noMissing}</span> : <List key="missing" items={summary.missingFields.map((code) => t.missing[code])} />,
      reasons.length === 0 ? <span key="reasons" className="text-muted-foreground">{text.usable}</span> : <List key="reasons" items={reasons} />,
    ];
  }
}

const List = ({ items }: { items: string[] }) => <ul className="flex flex-col gap-0.5">{items.map((item) => <li key={item}>{item}</li>)}</ul>;

"use client";

import { StatusBadge } from "@/design-system/components/badges";
import type { RelatedProduct } from "@/types/product-intelligence";
import { useIntelligenceLanguage } from "../language";
import { CheckboxField, NumberInput, OutcomeBadge, ProductPicker, RemoveButton, type PickedProduct } from "./shared";

const MAX_RELATED = 50;

export interface RelationDraft {
  product: PickedProduct & { status?: string };
  priority: number;
  isActive: boolean;
  /** Missing until the relation is saved: the API decides what is compatible. */
  compatibility?: RelatedProduct["compatibility"];
}

export function RelationsEditor({
  label,
  value,
  onChange,
  excluded,
}: {
  label: string;
  value: RelationDraft[];
  onChange: (value: RelationDraft[]) => void;
  excluded: readonly string[];
}) {
  const { t, nameOf, locale } = useIntelligenceLanguage();
  const update = (entry: RelationDraft, change: Partial<RelationDraft>) =>
    onChange(value.map((item) => (item === entry ? { ...item, ...change } : item)));

  return (
    <div className="flex flex-col gap-3">
      {value.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">{t.relations.empty}</p>
      ) : (
        <ul aria-label={label} className="divide-y divide-border/60 rounded-lg border border-border">
          {value.map((entry) => {
            const name = nameOf(entry.product);
            const { compatibility } = entry;
            return (
              <li key={entry.product.id} className="flex flex-col gap-2 px-3 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-foreground">{name}</span>
                    {entry.product.sku ? <span className="ms-2 font-mono text-[10px] text-muted-foreground">{entry.product.sku}</span> : null}
                    {entry.product.status && entry.product.status !== "ACTIVE" ? (
                      <StatusBadge variant="archived" className="ms-2">{t.common.inactive}</StatusBadge>
                    ) : null}
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    {t.relations.priority}
                    <NumberInput
                      min={0}
                      max={100}
                      value={entry.priority}
                      aria-label={`${t.relations.priority}: ${name}`}
                      onChange={(priority) => update(entry, { priority: Math.min(100, Math.max(0, Math.trunc(priority ?? 0))) })}
                      className="h-7 w-16 px-2 py-0"
                    />
                  </label>
                  <CheckboxField label={t.relations.active} checked={entry.isActive} onChange={(isActive) => update(entry, { isActive })} />
                  <RemoveButton name={name} onClick={() => onChange(value.filter((item) => item !== entry))} />
                </div>
                {compatibility ? (
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap gap-1.5">
                      <OutcomeBadge prefix={t.relations.sameRoutine} outcome={compatibility.sameRoutine} />
                      <OutcomeBadge prefix={t.relations.samePeriod} outcome={compatibility.samePeriod} />
                    </div>
                    {compatibility.reasons.map((reason) => (
                      <p key={reason.ruleId} dir="auto" className="text-[11px] text-muted-foreground">
                        {locale === "ar" ? (reason.reasonAr ?? reason.reasonEn) : reason.reasonEn}
                      </p>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-muted-foreground">{t.relations.afterSave}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {value.length >= MAX_RELATED ? (
        <p className="text-[11px] text-muted-foreground">{t.relations.limit}</p>
      ) : (
        <ProductPicker excluded={excluded} onPick={(product) => onChange([...value, { product, priority: 0, isActive: true }])} />
      )}
    </div>
  );
}

"use client";

import * as React from "react";
import { ChipMultiSelect, FormField, ToggleSwitch, describedBy, fieldClass } from "@/components/shared/form-fields";
import { StatusBadge } from "@/design-system/components/badges";
import type { AllergenPresence, CodedOption, IntelligenceField, IntelligenceOptions, IntelligenceState } from "@/types/product-intelligence";
import { useIntelligenceLanguage, type LanguageContext } from "../language";
import { textLimit } from "../utils/state";
import { IngredientPicker, MoveButtons, NumberInput, RemoveButton, useIngredientNames } from "./shared";

const ENUM_VALUES = {
  careClass: ["UNCLASSIFIED", "FACE_SKINCARE", "BODY_CARE", "HAIR_CARE", "OTHER"],
  usageFrequency: ["DAILY", "EVERY_OTHER_DAY", "WEEKLY_LIMIT", "AS_NEEDED"],
  ingredientsDeclaration: ["NOT_PROVIDED", "PARTIAL", "COMPLETE"],
  allergenDeclaration: ["NOT_PROVIDED", "NONE_DECLARED", "DECLARED"],
  sensitiveSkin: ["UNKNOWN", "SUITABLE", "NOT_SUITABLE"],
  generalCare: ["UNKNOWN", "SUITABLE", "NOT_SUITABLE"],
  restrictionStatus: ["NOT_REVIEWED", "NONE", "HAS_RESTRICTIONS"],
} as const satisfies Partial<Record<IntelligenceField, readonly string[]>>;
type EnumField = keyof typeof ENUM_VALUES;
const isEnum = (field: IntelligenceField): field is EnumField => field in ENUM_VALUES;

const TAXONOMY = {
  skinTypeIds: { options: "skinTypes", max: 20 },
  skinConcernIds: { options: "skinConcerns", max: 30 },
  beautyGoalIds: { options: "beautyGoals", max: 30 },
} as const;
type TaxonomyField = keyof typeof TAXONOMY;
const isTaxonomy = (field: IntelligenceField): field is TaxonomyField => field in TAXONOMY;

/** The value a freshly added field starts with. Null means the admin still has to choose. */
export function initialValue(field: IntelligenceField): unknown {
  if (isTaxonomy(field) || field === "ingredients" || field === "allergens") return [];
  if (field === "routineEnabled" || field === "recommendationEnabled") return true;
  if (field === "adminPriority") return 0;
  return null;
}

/** False while a field added in bulk edit or a template has no usable value yet. */
export function hasValue(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  return value !== null && value !== undefined && !(typeof value === "string" && value.trim() === "");
}

/**
 * One editor per intelligence field, shared by the product tab, bulk edit and templates so that a field looks and behaves
 * the same everywhere.
 */
export function FieldControl({
  field,
  value,
  onChange,
  options,
  error,
  label,
  extraOption,
}: {
  field: IntelligenceField;
  value: unknown;
  onChange: (value: never) => void;
  options: IntelligenceOptions | undefined;
  error?: string;
  label?: string;
  /** A saved option that is no longer offered, so it can still be shown. */
  extraOption?: CodedOption | null;
}) {
  const language = useIntelligenceLanguage();
  const { t, nameOf } = language;
  const id = `${React.useId()}-${field}`;
  const change = onChange as (next: unknown) => void;
  const title = label ?? t.fields[field];
  const hint = t.hints[field];
  const wiring = describedBy(id, error, hint);

  if (isTaxonomy(field)) {
    const { options: key, max } = TAXONOMY[field];
    return (
      <ChipMultiSelect
        label={title}
        options={(options?.[key] ?? []).map((option) => ({ id: option.id, name: nameOf(option) }))}
        value={value as string[]}
        onChange={change}
        isLoading={!options}
        error={error}
        emptyText={t.common.noOptions}
        max={max}
        countText={(count) => `${count} ${t.common.selected}`}
      />
    );
  }
  if (field === "ingredients") return <IngredientList label={title} value={value as IntelligenceState["ingredients"]} onChange={change} error={error} />;
  if (field === "allergens") return <AllergenList label={title} value={value as IntelligenceState["allergens"]} onChange={change} error={error} />;

  if (field === "routineEnabled" || field === "recommendationEnabled") {
    return (
      <div className="flex flex-col gap-1">
        <ToggleSwitch id={id} checked={value as boolean} onChange={change} label={title} description={hint} />
        {error ? <p role="alert" className="text-[11px] font-medium text-destructive">{error}</p> : null}
      </div>
    );
  }

  return (
    <FormField id={id} label={title} error={error} hint={hint}>
      {isEnum(field) ? (
        <select {...wiring} value={(value as string | null) ?? ""} onChange={(event) => change(event.target.value || null)} className={fieldClass}>
          {field === "usageFrequency" || value === null ? <option value="">{t.common.notSet}</option> : null}
          {ENUM_VALUES[field].map((option) => (
            <option key={option} value={option}>
              {enumLabel(field, option, language)}
            </option>
          ))}
        </select>
      ) : field === "useMorning" || field === "useEvening" ? (
        <select
          {...wiring}
          value={value === null ? "" : String(value)}
          onChange={(event) => change(event.target.value === "" ? null : event.target.value === "true")}
          className={fieldClass}
        >
          <option value="">{t.common.notSet}</option>
          <option value="true">{t.common.yes}</option>
          <option value="false">{t.common.no}</option>
        </select>
      ) : field === "routineStepId" ? (
        <select {...wiring} value={(value as string | null) ?? ""} onChange={(event) => change(event.target.value || null)} className={fieldClass}>
          <option value="">{t.common.notSet}</option>
          {extraOption && !options?.routineSteps.some((step) => step.id === extraOption.id) ? (
            <option value={extraOption.id}>
              {nameOf(extraOption)} ({t.common.inactive})
            </option>
          ) : null}
          {options?.routineSteps.map((step) => (
            <option key={step.id} value={step.id}>
              {nameOf(step)}
            </option>
          ))}
        </select>
      ) : field === "maxUsesPerWeek" ? (
        <NumberInput {...wiring} min={1} max={7} value={value as number | null} onChange={change} />
      ) : field === "adminPriority" ? (
        <NumberInput {...wiring} min={0} max={100} value={value as number | null} onChange={(next) => change(next ?? 0)} />
      ) : (
        <TextControl field={field} wiring={wiring} value={value as string | null} onChange={change} />
      )}
    </FormField>
  );
}

function TextControl({
  field,
  wiring,
  value,
  onChange,
}: {
  field: IntelligenceField;
  wiring: ReturnType<typeof describedBy>;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const props = {
    ...wiring,
    value: value ?? "",
    maxLength: textLimit(field) ?? undefined,
    className: fieldClass,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value === "" ? null : event.target.value),
  };
  if (field === "ingredientsSource") return <input {...props} dir="auto" />;
  const arabic = field.endsWith("Ar");
  return <textarea {...props} rows={3} dir={arabic ? "rtl" : "ltr"} lang={arabic ? "ar" : "en"} />;
}

function IngredientList({
  label,
  value,
  onChange,
  error,
}: {
  label: string;
  value: IntelligenceState["ingredients"];
  onChange: (value: IntelligenceState["ingredients"]) => void;
  error?: string;
}) {
  const { t, nameOf } = useIntelligenceLanguage();
  const names = useIngredientNames();
  const move = (from: number, to: number) => {
    const next = [...value];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 text-xs font-semibold text-foreground">{label}</legend>
      <p className="text-[11px] text-muted-foreground">{t.ingredients.orderHint}</p>
      {value.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">{t.ingredients.empty}</p>
      ) : (
        <ol aria-label={t.ingredients.list} className="max-h-96 divide-y divide-border/60 overflow-y-auto rounded-lg border border-border">
          {value.map((entry, index) => {
            const known = names.get(entry.ingredientId);
            const name = nameOf(known);
            return (
              <li key={entry.ingredientId} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                <MoveButtons name={name} index={index} count={value.length} onMove={(to) => move(index, to)} />
                <span className="min-w-0 flex-1 font-medium text-foreground">{name}</span>
                {known?.isAllergen ? <StatusBadge variant="pending">{t.ingredients.isAllergen}</StatusBadge> : null}
                {known?.isActive === false ? <StatusBadge variant="archived">{t.ingredients.inactive}</StatusBadge> : null}
                <label className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={entry.isKey}
                    aria-label={`${t.ingredients.key}: ${name}`}
                    onChange={(event) => onChange(value.map((item) => (item === entry ? { ...item, isKey: event.target.checked } : item)))}
                    className="size-3.5 accent-primary"
                  />
                  {t.ingredients.key}
                </label>
                <RemoveButton name={name} onClick={() => onChange(value.filter((item) => item !== entry))} />
              </li>
            );
          })}
        </ol>
      )}
      <IngredientPicker
        excluded={value.map((entry) => entry.ingredientId)}
        onPick={(ingredient) => onChange([...value, { ingredientId: ingredient.id, isKey: false }])}
      />
      {error ? <p role="alert" className="text-[11px] font-medium text-destructive">{error}</p> : null}
    </fieldset>
  );
}

function AllergenList({
  label,
  value,
  onChange,
  error,
}: {
  label: string;
  value: IntelligenceState["allergens"];
  onChange: (value: IntelligenceState["allergens"]) => void;
  error?: string;
}) {
  const { t, nameOf } = useIntelligenceLanguage();
  const names = useIngredientNames();
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 text-xs font-semibold text-foreground">{label}</legend>
      {value.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">{t.ingredients.allergensEmpty}</p>
      ) : (
        <ul aria-label={t.ingredients.allergenList} className="divide-y divide-border/60 rounded-lg border border-border">
          {value.map((entry) => {
            const name = nameOf(names.get(entry.ingredientId));
            return (
              <li key={entry.ingredientId} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                <span className="min-w-0 flex-1 font-medium text-foreground">{name}</span>
                <select
                  aria-label={name}
                  value={entry.presence}
                  onChange={(event) =>
                    onChange(value.map((item) => (item === entry ? { ...item, presence: event.target.value as AllergenPresence } : item)))
                  }
                  className="h-7 rounded-md border border-border bg-card px-2 text-[11px]"
                >
                  <option value="CONTAINS">{t.allergenPresence.CONTAINS}</option>
                  <option value="MAY_CONTAIN">{t.allergenPresence.MAY_CONTAIN}</option>
                </select>
                <RemoveButton name={name} onClick={() => onChange(value.filter((item) => item !== entry))} />
              </li>
            );
          })}
        </ul>
      )}
      <IngredientPicker
        allergensOnly
        excluded={value.map((entry) => entry.ingredientId)}
        onPick={(ingredient) => onChange([...value, { ingredientId: ingredient.id, presence: "CONTAINS" }])}
      />
      {error ? <p role="alert" className="text-[11px] font-medium text-destructive">{error}</p> : null}
    </fieldset>
  );
}

function enumLabel(field: EnumField, value: string, { t }: LanguageContext): string {
  return (t[field] as Record<string, string>)[value] ?? value;
}

/** A field value as short text, for the bulk preview. Ingredients the screen has never loaded are counted, not guessed. */
export function useDescribeValue(options: IntelligenceOptions | undefined) {
  const language = useIntelligenceLanguage();
  const names = useIngredientNames();
  const { t, nameOf, locale } = language;
  return (field: IntelligenceField, value: unknown): string => {
    const join = (parts: string[]) => parts.join(locale === "ar" ? "، " : ", ");
    if (!hasValue(value)) return "—";
    if (typeof value === "boolean") return value ? t.common.yes : t.common.no;
    if (isEnum(field)) return enumLabel(field, value as string, language);
    if (field === "routineStepId") return nameOf(options?.routineSteps.find((step) => step.id === value));
    if (isTaxonomy(field)) {
      const list = options?.[TAXONOMY[field].options] ?? [];
      return join((value as string[]).map((id) => nameOf(list.find((option) => option.id === id))));
    }
    if (field === "ingredients" || field === "allergens") {
      const entries = value as Array<{ ingredientId: string }>;
      const known = entries.map((entry) => names.get(entry.ingredientId)).filter((item) => item !== undefined);
      const unknown = entries.length - known.length;
      return join([...known.map(nameOf), ...(unknown > 0 ? [known.length > 0 ? `+${unknown}` : `${unknown}`] : [])]);
    }
    return String(value);
  };
}

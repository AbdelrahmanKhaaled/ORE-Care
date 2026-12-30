"use client";

import * as React from "react";
import { ChipMultiSelect, FormField } from "@/components/shared/form-fields";
import { SelectField } from "@/features/product-intelligence/components/library-shared";
import { CheckboxField, IngredientPicker, NumberInput, RemoveButton, useIngredientNames } from "@/features/product-intelligence/components/shared";
import { useIntelligenceOptions } from "@/features/product-intelligence/hooks/use-product-intelligence";
import { useIntelligenceLanguage } from "@/features/product-intelligence/language";
import type { PreviewProfile } from "@/types/skin-routine";
import { INTELLIGENCE_COPY } from "@/features/skin-intelligence/copy";
import { ROUTINE_COPY } from "../copy";

export const EMPTY_PREVIEW_PROFILE: PreviewProfile = { ageRange: "AGE_25_35", skinTypeId: null, sensitivity: "LOW", concernIds: [], goalIds: [], allergyIngredientIds: [], complexity: "BASIC", budget: null };

/** The answers of a made-up customer. Needs an `IngredientNamesProvider`. `forRoutine` adds what only a routine uses. */
export function PreviewProfileFields({ profile, onChange, forRoutine = false }: { profile: PreviewProfile; onChange: (change: Partial<PreviewProfile>) => void; forRoutine?: boolean }) {
  const { t, locale, nameOf } = useIntelligenceLanguage();
  const copy = ROUTINE_COPY[locale];
  const options = useIntelligenceOptions();
  const names = useIngredientNames();
  const budgetId = React.useId();
  const chips = (key: "concernIds" | "goalIds", items: Array<{ id: string; nameEn: string; nameAr: string | null }> | undefined, label: string) => (
    <ChipMultiSelect
      label={label}
      options={(items ?? []).map((item) => ({ id: item.id, name: nameOf(item) }))}
      value={profile[key]}
      onChange={(ids) => onChange({ [key]: ids })}
      isLoading={!options.data}
      emptyText={t.common.noOptions}
      max={10}
      countText={(count) => `${count} ${t.common.selected}`}
    />
  );
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <SelectField label={copy.age} value={profile.ageRange ?? "UNKNOWN"} onChange={(age) => onChange({ ageRange: age === "UNKNOWN" ? null : (age as PreviewProfile["ageRange"]) })}>
          {(["UNDER_18", "AGE_18_25", "AGE_25_35", "AGE_35_PLUS", "UNKNOWN"] as const).map((age) => <option key={age} value={age}>{copy.ages[age]}</option>)}
        </SelectField>
        <SelectField label={copy.skinType} value={profile.skinTypeId ?? ""} onChange={(id) => onChange({ skinTypeId: id || null })}>
          <option value="">{copy.notSure}</option>
          {options.data?.skinTypes.map((type) => <option key={type.id} value={type.id}>{nameOf(type)}</option>)}
        </SelectField>
        <SelectField label={copy.sensitivity} value={profile.sensitivity} onChange={(value) => onChange({ sensitivity: value as PreviewProfile["sensitivity"] })}>
          {(["LOW", "MODERATE", "HIGH", "NOT_SURE"] as const).map((value) => <option key={value} value={value}>{copy.sensitivities[value]}</option>)}
        </SelectField>
        {forRoutine ? (
          <>
            <SelectField label={copy.complexity} value={profile.complexity} onChange={(value) => onChange({ complexity: value as PreviewProfile["complexity"] })}>
              <option value="BASIC">{copy.basic}</option>
              <option value="COMPLETE">{copy.complete}</option>
            </SelectField>
            <FormField id={budgetId} label={copy.budget}>
              <NumberInput id={budgetId} min={0} max={100000} value={profile.budget} onChange={(budget) => onChange({ budget })} />
            </FormField>
          </>
        ) : null}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {chips("concernIds", options.data?.skinConcerns, copy.concerns)}
        {chips("goalIds", options.data?.beautyGoals, copy.goals)}
        <div role="group" aria-label={copy.allergies} className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-foreground">{copy.allergies}</span>
          <CheckboxField label={INTELLIGENCE_COPY[locale].scenarios.allergyUnknown} checked={profile.allergiesUnknown ?? false} onChange={(allergiesUnknown) => onChange({ allergiesUnknown, ...(allergiesUnknown && { allergyIngredientIds: [] }) })} />
          <IngredientPicker excluded={profile.allergyIngredientIds} onPick={({ id }) => onChange({ allergiesUnknown: false, allergyIngredientIds: [...profile.allergyIngredientIds, id] })} />
          <ul className="flex flex-wrap gap-2">
            {profile.allergyIngredientIds.map((id) => (
              <li key={id} className="flex items-center gap-1 rounded-full border border-border ps-3 text-xs">
                {nameOf(names.get(id))}
                <RemoveButton name={nameOf(names.get(id))} onClick={() => onChange({ allergyIngredientIds: profile.allergyIngredientIds.filter((other) => other !== id) })} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}

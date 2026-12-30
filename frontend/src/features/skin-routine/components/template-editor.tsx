"use client";

import * as React from "react";
import { PlusIcon } from "lucide-react";
import { StatusBadge } from "@/design-system/components/badges";
import { BrandButton } from "@/design-system/components/buttons";
import { SurfaceCard } from "@/design-system/components/cards";
import { SelectField, TextField } from "@/features/product-intelligence/components/library-shared";
import { CheckboxField, MoveButtons, RemoveButton } from "@/features/product-intelligence/components/shared";
import { useIntelligenceLanguage } from "@/features/product-intelligence/language";
import type { RoutineStepOption, RoutineTemplate, RoutineTemplatePeriod, RoutineTemplateStep, StepRequirement } from "@/types/skin-routine";
import { ROUTINE_COPY } from "../copy";

interface EditorProps {
  config: RoutineTemplate;
  steps: RoutineStepOption[];
  maxSteps: number;
  readOnly: boolean;
  onChange: (config: RoutineTemplate) => void;
}

/** Titles, steps and their order. Rules about steps are checked by the backend when it is saved or tried out. */
export function TemplateEditor({ config, steps, maxSteps, readOnly, onChange }: EditorProps) {
  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      {(["morning", "evening"] as const).map((name) => (
        <PeriodEditor
          key={name}
          name={name}
          value={config[name]}
          steps={steps.filter((step) => step[name])}
          allSteps={steps}
          maxSteps={maxSteps}
          readOnly={readOnly}
          onChange={(period) => onChange({ ...config, [name]: period })}
        />
      ))}
    </div>
  );
}

function PeriodEditor({ name, value, steps, allSteps, maxSteps, readOnly, onChange }: {
  name: "morning" | "evening";
  value: RoutineTemplatePeriod;
  steps: RoutineStepOption[];
  allSteps: RoutineStepOption[];
  maxSteps: number;
  readOnly: boolean;
  onChange: (value: RoutineTemplatePeriod) => void;
}) {
  const { t, locale, nameOf } = useIntelligenceLanguage();
  const copy = ROUTINE_COPY[locale];
  const [adding, setAdding] = React.useState("");
  const missing = (text: string) => (text.trim() ? undefined : t.validation.required);
  const setSteps = (next: RoutineTemplateStep[]) => onChange({ ...value, steps: next });
  const available = steps.filter((step) => step.isActive && !value.steps.some((used) => used.code === step.code));

  return (
    <SurfaceCard className="p-4">
      <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-4">
        <legend className="mb-3 text-sm font-semibold text-foreground">{copy[name]}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={copy.titleEn} required dir="ltr" maxLength={100} value={value.titleEn} error={missing(value.titleEn)} onChange={(titleEn) => onChange({ ...value, titleEn })} />
          <TextField label={copy.titleAr} required dir="rtl" maxLength={100} value={value.titleAr} error={missing(value.titleAr)} onChange={(titleAr) => onChange({ ...value, titleAr })} />
          <TextField label={copy.descriptionEn} dir="ltr" maxLength={500} value={value.descriptionEn} onChange={(text) => onChange({ ...value, descriptionEn: text || null })} />
          <TextField label={copy.descriptionAr} dir="rtl" maxLength={500} value={value.descriptionAr} onChange={(text) => onChange({ ...value, descriptionAr: text || null })} />
        </div>
        <h3 className="text-xs font-semibold text-foreground">{copy.steps}</h3>
        <ol className="flex flex-col gap-3">
          {value.steps.map((step, index) => {
            const definition = allSteps.find((item) => item.code === step.code);
            const stepName = definition ? nameOf(definition) : step.code;
            const update = (change: Partial<RoutineTemplateStep>) => setSteps(value.steps.map((other, position) => (position === index ? { ...step, ...change } : other)));
            const core = definition?.isCore ?? false;
            return (
              <li key={step.code} aria-label={stepName} className="flex flex-col gap-3 rounded-xl border border-border/80 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-xs font-bold text-foreground">{index + 1}. {stepName}</h4>
                  {core ? <StatusBadge variant="admin" dot={false}>{copy.core}</StatusBadge> : null}
                  {definition?.isActive === false ? <StatusBadge variant="suspended" dot={false}>{copy.switchedOff}</StatusBadge> : null}
                  {readOnly ? null : (
                    <span className="ms-auto flex items-center gap-1">
                      <MoveButtons
                        name={stepName}
                        index={index}
                        count={value.steps.length}
                        onMove={(to) => {
                          const next = [...value.steps];
                          next.splice(to, 0, ...next.splice(index, 1));
                          setSteps(next);
                        }}
                      />
                      {core ? null : <RemoveButton name={stepName} onClick={() => setSteps(value.steps.filter((other) => other !== step))} />}
                    </span>
                  )}
                </div>
                {core ? (
                  <p className="text-[11px] text-muted-foreground">{copy.coreHint}</p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(["basic", "complete"] as const).map((routine) => (
                      <SelectField key={routine} label={copy[routine]} value={step[routine]} onChange={(next) => update({ [routine]: next as StepRequirement })}>
                        {(["REQUIRED", "OPTIONAL", "OFF"] as const).map((option) => <option key={option} value={option}>{copy.requirement[option]}</option>)}
                      </SelectField>
                    ))}
                  </div>
                )}
                {core ? <CheckboxField label={copy.generalCare} checked={step.generalCare} onChange={(generalCare) => update({ generalCare })} /> : null}
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField label={copy.descriptionEn} dir="ltr" maxLength={500} value={step.descriptionEn} onChange={(text) => update({ descriptionEn: text || null })} />
                  <TextField label={copy.descriptionAr} dir="rtl" maxLength={500} value={step.descriptionAr} onChange={(text) => update({ descriptionAr: text || null })} />
                </div>
              </li>
            );
          })}
        </ol>
        {!readOnly && available.length > 0 && value.steps.length < maxSteps ? (
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <SelectField label={copy.addStep} value={adding} onChange={setAdding}>
                <option value="">{t.common.notSet}</option>
                {available.map((step) => <option key={step.code} value={step.code}>{nameOf(step)}</option>)}
              </SelectField>
            </div>
            <BrandButton
              variant="outline"
              size="sm"
              disabled={!available.some((step) => step.code === adding)}
              leftIcon={<PlusIcon className="size-3.5" aria-hidden="true" />}
              onClick={() => {
                const added = available.find((step) => step.code === adding)!;
                const requirement: StepRequirement = added.isCore ? "REQUIRED" : "OPTIONAL";
                // Placed by the usual order of use; sunscreen therefore stays last.
                const at = value.steps.findIndex((step) => (allSteps.find((item) => item.code === step.code)?.sortOrder ?? 0) > added.sortOrder);
                const next = [...value.steps];
                next.splice(at === -1 ? next.length : at, 0, { code: added.code, basic: added.isCore ? "REQUIRED" : "OFF", complete: requirement, generalCare: added.isCore, descriptionEn: null, descriptionAr: null });
                setSteps(next);
                setAdding("");
              }}
            >
              {copy.add}
            </BrandButton>
          </div>
        ) : null}
      </fieldset>
    </SurfaceCard>
  );
}

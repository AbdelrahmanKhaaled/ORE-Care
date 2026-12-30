"use client";

import * as React from "react";
import { ToggleSwitch } from "@/components/shared/form-fields";
import { StatusBadge } from "@/design-system/components/badges";
import { SurfaceCard } from "@/design-system/components/cards";
import { SelectField, TextField } from "@/features/product-intelligence/components/library-shared";
import { CheckboxField, MoveButtons } from "@/features/product-intelligence/components/shared";
import { useIntelligenceLanguage } from "@/features/product-intelligence/language";
import type { QuestionnaireConfig, QuestionnaireQuestion, QuestionnaireTexts, QuestionRules } from "@/types/skin-questionnaire";
import { QUESTIONNAIRE_COPY } from "../copy";

interface EditorProps {
  config: QuestionnaireConfig;
  rules: QuestionRules[];
  readOnly: boolean;
  onChange: (config: QuestionnaireConfig) => void;
}

const moved = <T,>(items: T[], from: number, to: number) => {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};
const replaced = <T,>(items: T[], index: number, item: T) => items.map((other, position) => (position === index ? item : other));

/** Wording, order, optional questions and conditions. Questions and answers themselves are fixed by the backend. */
export function QuestionnaireEditor({ config, rules, readOnly, onChange }: EditorProps) {
  const { locale } = useIntelligenceLanguage();
  const copy = QUESTIONNAIRE_COPY[locale];
  const { screens } = config;
  const title = (item: QuestionnaireTexts) => (locale === "ar" ? item.titleAr : item.titleEn);
  const questions = screens.flatMap((screen) => screen.questions);

  return (
    <ol className="flex flex-col gap-4">
      {screens.map((screen, index) => {
        const update = (change: Partial<typeof screen>) => onChange({ screens: replaced(screens, index, { ...screen, ...change }) });
        const heading = copy.screen(index + 1, title(screen));
        return (
          <li key={screen.key}>
            <SurfaceCard className="p-0">
              <details>
                <summary className="flex cursor-pointer items-center justify-between gap-3 p-4 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {heading}
                  {readOnly ? null : (
                    // A click on the arrows moves the screen; it must not open or close it.
                    <span onClick={(event) => event.preventDefault()}>
                      <MoveButtons name={title(screen)} index={index} count={screens.length} onMove={(to) => onChange({ screens: moved(screens, index, to) })} />
                    </span>
                  )}
                </summary>
                <fieldset disabled={readOnly} aria-label={heading} className="flex min-w-0 flex-col gap-5 border-t border-border p-4">
                  <Texts value={screen} onChange={update} />
                  <ol className="flex flex-col gap-4">
                    {screen.questions.map((question, position) => (
                      <li key={question.key} className="rounded-xl border border-border/80 p-4">
                        <QuestionEditor
                          question={question}
                          readOnly={readOnly}
                          rules={rules.find((item) => item.key === question.key)!}
                          questions={questions}
                          move={
                            readOnly || screen.questions.length < 2 ? null : (
                              <MoveButtons name={title(question)} index={position} count={screen.questions.length} onMove={(to) => update({ questions: moved(screen.questions, position, to) })} />
                            )
                          }
                          onChange={(next) => update({ questions: replaced(screen.questions, position, next) })}
                        />
                      </li>
                    ))}
                  </ol>
                </fieldset>
              </details>
            </SurfaceCard>
          </li>
        );
      })}
    </ol>
  );
}

function Texts({ value, onChange }: { value: QuestionnaireTexts; onChange: (change: Partial<QuestionnaireTexts>) => void }) {
  const { t, locale } = useIntelligenceLanguage();
  const copy = QUESTIONNAIRE_COPY[locale];
  const missing = (text: string) => (text.trim() ? undefined : t.validation.required);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField label={copy.titleEn} required dir="ltr" maxLength={150} value={value.titleEn} error={missing(value.titleEn)} onChange={(titleEn) => onChange({ titleEn })} />
      <TextField label={copy.titleAr} required dir="rtl" maxLength={150} value={value.titleAr} error={missing(value.titleAr)} onChange={(titleAr) => onChange({ titleAr })} />
      <TextField label={copy.descriptionEn} dir="ltr" maxLength={500} value={value.descriptionEn} onChange={(text) => onChange({ descriptionEn: text || null })} />
      <TextField label={copy.descriptionAr} dir="rtl" maxLength={500} value={value.descriptionAr} onChange={(text) => onChange({ descriptionAr: text || null })} />
    </div>
  );
}

function QuestionEditor({
  question,
  readOnly,
  rules,
  questions,
  move,
  onChange,
}: {
  question: QuestionnaireQuestion;
  readOnly: boolean;
  rules: QuestionRules;
  questions: QuestionnaireQuestion[];
  move: React.ReactNode;
  onChange: (question: QuestionnaireQuestion) => void;
}) {
  const { t, locale } = useIntelligenceLanguage();
  const copy = QUESTIONNAIRE_COPY[locale];
  const id = React.useId();
  const title = (item: QuestionnaireTexts) => (locale === "ar" ? item.titleAr : item.titleEn);
  const update = (change: Partial<QuestionnaireQuestion>) => onChange({ ...question, ...change });
  const condition = question.visibleWhen;
  const source = condition ? questions.find((item) => item.key === condition.question) : undefined;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-xs font-bold text-foreground">{title(question)}</h3>
        <span className="font-mono text-[11px] text-muted-foreground">{question.key}</span>
        <StatusBadge variant={rules.required ? "admin" : "draft"} dot={false}>{rules.required ? copy.required : copy.optional}</StatusBadge>
        {question.isActive ? null : <StatusBadge variant="suspended" dot={false}>{copy.off}</StatusBadge>}
        <span className="ms-auto">{move}</span>
      </div>
      {rules.protected ? (
        <p className="text-[11px] text-muted-foreground">{copy.protected}</p>
      ) : (
        <ToggleSwitch id={id} label={copy.ask} checked={question.isActive} onChange={(isActive) => update({ isActive })} />
      )}
      <Texts value={question} onChange={update} />

      {rules.conditionOn.length > 0 ? (
        <div className="flex flex-col gap-3">
          <SelectField label={copy.condition} value={condition?.question ?? ""} onChange={(key) => update({ visibleWhen: key ? { question: key, in: [] } : null })}>
            <option value="">{copy.always}</option>
            {rules.conditionOn.map((key) => {
              const item = questions.find((other) => other.key === key);
              return item ? <option key={key} value={key}>{copy.when(title(item))}</option> : null;
            })}
          </SelectField>
          {condition && source ? (
            <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
              <legend className="mb-1.5 text-xs font-semibold">{copy.conditionAnswers}</legend>
              {source.options.map((option) => (
                <CheckboxField
                  key={option.code}
                  label={locale === "ar" ? option.labelAr : option.labelEn}
                  checked={condition.in.includes(option.code)}
                  onChange={(checked) => update({ visibleWhen: { ...condition, in: checked ? [...condition.in, option.code] : condition.in.filter((code) => code !== option.code) } })}
                />
              ))}
              {condition.in.length === 0 ? <p className="w-full text-[11px] font-medium text-destructive">{t.validation.required}</p> : null}
            </fieldset>
          ) : null}
        </div>
      ) : null}

      {question.options.length > 0 || rules.managedList ? (
        <div className="flex flex-col gap-3">
          <h4 className="text-xs font-semibold text-foreground">{copy.answers}</h4>
          {rules.managedList ? <p className="text-[11px] text-muted-foreground">{copy.managed[rules.managedList]} {copy.managedHint}</p> : null}
          {question.options.map((option, index) => {
            const set = (change: Partial<typeof option>) => update({ options: replaced(question.options, index, { ...option, ...change }) });
            const missing = (text: string) => (text.trim() ? undefined : t.validation.required);
            return (
              <div key={option.code} className="grid items-start gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <TextField label={copy.labelEn(option.code)} dir="ltr" maxLength={100} value={option.labelEn} error={missing(option.labelEn)} onChange={(labelEn) => set({ labelEn })} />
                <TextField label={copy.labelAr(option.code)} dir="rtl" maxLength={100} value={option.labelAr} error={missing(option.labelAr)} onChange={(labelAr) => set({ labelAr })} />
                <span className="flex items-center gap-2 sm:mt-7">
                  {rules.protected ? null : (
                    <CheckboxField label={t.common.active} checked={option.isActive} onChange={(isActive) => set({ isActive })} />
                  )}
                  {readOnly ? null : (
                    <MoveButtons name={option.code} index={index} count={question.options.length} onMove={(to) => update({ options: moved(question.options, index, to) })} />
                  )}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

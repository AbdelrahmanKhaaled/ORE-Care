"use client";

import { Check, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { fieldSurface, Input } from "@/components/ui/input";
import { OwnedProductsEditor } from "@/features/skin-profile/components/owned-products";
import { SearchablePicker, useSearchTerm } from "@/features/skin-profile/components/searchable-picker";
import { useIngredientSearch } from "@/features/skin-profile/hooks/use-skin-profile";
import { useSkinLanguage } from "@/features/skin-profile/language";
import { type AllergyDraft, type Draft, type DraftChanges, type Problems, isAnswered, toggleChoice } from "@/features/skin-profile/lib/questionnaire";
import { cn } from "@/lib/utils";
import type { AnswerKey, Question, QuestionOption } from "@/types/skin-profile";

interface QuestionFieldProps {
  question: Question;
  draft: Draft;
  problem: Problems[Question["key"]];
  onChange: (changes: DraftChanges) => void;
}

/** One question of the questionnaire, rendered from its definition. */
export function QuestionField({ question, draft, problem, onChange }: QuestionFieldProps) {
  const { t, text } = useSkinLanguage();
  const id = `skin-${question.key}`;
  const title = text(question, "title");
  const hint = [
    text(question, "description"),
    question.type === "MULTI_SELECT" && question.maxSelections && question.options.length > question.maxSelections ? t.form.chooseUpTo(question.maxSelections) : null,
  ]
    .filter(Boolean)
    .join(" ");
  const describedBy = cn(hint && `${id}-hint`, problem && `${id}-error`) || undefined;
  const key = question.key as AnswerKey;
  const invalid = problem ? true : undefined;
  const single = question.type === "SINGLE_SELECT" || question.type === "NUMBER" || question.type === "TIME" || question.type === "TIMEZONE";

  let control;
  if (question.type === "OWNED_PRODUCTS") {
    control = <OwnedProductsEditor />;
  } else if (question.type === "NUMBER") {
    control = (
      <Input
        id={id}
        inputMode="decimal"
        dir="ltr"
        value={draft.budget}
        onChange={(event) => onChange({ budget: event.target.value.trim() })}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        trailing={question.currency ? <span className="text-sm font-semibold">{question.currency}</span> : null}
        containerClassName="sm:max-w-xs"
      />
    );
  } else if (question.type === "TIME") {
    control = (
      <Input id={id} type="time" value={String(draft[key])} onChange={(event) => onChange({ [key]: event.target.value })} aria-describedby={describedBy} aria-invalid={invalid} containerClassName="sm:max-w-xs" />
    );
  } else if (question.type === "TIMEZONE") {
    control = <TimezoneField id={id} value={draft.timezone} describedBy={describedBy} onChange={(timezone) => onChange({ timezone })} />;
  } else {
    const multiple = question.type !== "SINGLE_SELECT";
    const selected = question.key === "allergies" ? draft.allergies.selection : multiple ? (draft[key] as string[]) : [draft[key] as string];
    const full = question.maxSelections !== null && selected.length >= question.maxSelections;
    const choose = (option: QuestionOption) => {
      if (!multiple) return onChange({ [key]: option.value });
      const next = toggleChoice(selected, option, question.options);
      if (question.key !== "allergies") return onChange({ [key]: next });
      onChange({ allergies: { selection: next, ingredients: next.includes("KNOWN") ? draft.allergies.ingredients : [] } });
    };
    control = (
      <div className="flex flex-col gap-4">
        <div className="grid gap-2.5 sm:grid-cols-2">
          {question.options.map((option) => {
            const checked = selected.includes(option.value);
            const description = text(option, "description");
            return (
              <label
                key={option.value}
                className={cn(
                  "relative flex min-h-13 cursor-pointer items-center gap-3 rounded-card border px-4 py-3 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-500",
                  checked ? "border-brand-600 bg-lavender" : "border-line-strong bg-surface hover:border-brand-300",
                  multiple && !checked && full && !option.exclusive && "cursor-not-allowed opacity-50",
                )}
              >
                <input
                  type={multiple ? "checkbox" : "radio"}
                  name={id}
                  value={option.value}
                  checked={checked}
                  disabled={multiple && !checked && full && !option.exclusive}
                  onChange={() => choose(option)}
                  aria-describedby={describedBy}
                  className="sr-only"
                />
                <span aria-hidden="true" className={cn("flex size-5 shrink-0 items-center justify-center border", multiple ? "rounded-md" : "rounded-full", checked ? "border-brand-600 bg-brand-600 text-white" : "border-line-strong")}>
                  {checked ? <Check className="size-3.5" /> : null}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-semibold break-words text-ink">{text(option, "label")}</span>
                  {description ? <span className="text-xs text-muted">{description}</span> : null}
                </span>
              </label>
            );
          })}
        </div>
        {question.key === "allergies" && selected.includes("KNOWN") ? (
          <IngredientField value={draft.allergies} onChange={(ingredients) => onChange({ allergies: { selection: selected, ingredients } })} />
        ) : null}
      </div>
    );
  }

  const heading = (
    <>
      {title}
      {question.required ? null : <span className="ms-2 text-xs font-normal text-muted">{t.form.optional}</span>}
    </>
  );
  const body = (
    <>
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
      {problem ? (
        <p id={`${id}-error`} className="text-sm font-semibold text-danger">
          {t.form.problems[problem]}
        </p>
      ) : null}
      {control}
      {single && !question.required && isAnswered(draft, question.key) ? (
        <Button variant="link" className="w-fit text-sm" onClick={() => onChange({ [key]: "" })}>
          {t.form.clear}
        </Button>
      ) : null}
    </>
  );

  // Groups of choices are named by a legend, single inputs by a label.
  return question.type === "NUMBER" || question.type === "TIME" || question.type === "TIMEZONE" ? (
    <div className="flex flex-col gap-3">
      <label htmlFor={id} className="text-base font-bold text-ink">
        {heading}
      </label>
      {body}
    </div>
  ) : (
    <fieldset id={id} tabIndex={-1} aria-describedby={describedBy} className="flex min-w-0 flex-col gap-3 outline-none">
      <legend className="mb-3 text-base font-bold text-ink">{heading}</legend>
      {body}
    </fieldset>
  );
}

function IngredientField({ value, onChange }: { value: AllergyDraft; onChange: (ingredients: AllergyDraft["ingredients"]) => void }) {
  const { t, text } = useSkinLanguage();
  const search = useSearchTerm();
  const found = useIngredientSearch(search.term);
  const chosen = new Set(value.ingredients.map((ingredient) => ingredient.id));
  return (
    <div className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4">
      {value.ingredients.length > 0 ? (
        <ul aria-label={t.form.chosenIngredients} className="flex flex-wrap gap-2">
          {value.ingredients.map((ingredient) => {
            const name = text(ingredient, "name");
            return (
              <li key={ingredient.id} className="inline-flex items-center gap-1 rounded-full bg-lavender ps-4 text-sm font-semibold text-brand-700">
                {name}
                <Button variant="ghost" size="icon-sm" aria-label={t.form.remove(name)} onClick={() => onChange(value.ingredients.filter((item) => item.id !== ingredient.id))}>
                  <X aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <SearchablePicker
        search={search}
        label={t.form.ingredientSearch}
        hint={t.form.ingredientHint}
        resultsLabel={t.form.ingredientResults}
        emptyText={t.form.ingredientNone}
        errorText={t.form.ingredientFailed}
        results={search.term ? found.data?.filter((item) => !chosen.has(item.id)).map((item) => ({ id: item.id, name: text(item, "name") })) : undefined}
        loading={search.term !== "" && found.isFetching}
        failed={found.isError}
        addLabel={t.owned.add}
        onAdd={(id) => {
          const ingredient = found.data?.find((item) => item.id === id);
          if (ingredient) onChange([...value.ingredients, ingredient]);
          search.setText("");
        }}
      />
    </div>
  );
}

export function TimezoneField({ id, value, describedBy, onChange }: { id: string; value: string; describedBy?: string; onChange: (timezone: string) => void }) {
  const { t } = useSkinLanguage();
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = [...new Set([...Intl.supportedValuesOf("timeZone"), here, value].filter(Boolean))].sort();
  return (
    <div className="flex flex-col gap-2 sm:max-w-md">
      <select id={id} dir="ltr" value={value} aria-describedby={describedBy} onChange={(event) => onChange(event.target.value)} className={cn(fieldSurface, "h-13 px-4 text-[0.9375rem]")}>
        <option value="">{t.form.timezonePlaceholder}</option>
        {zones.map((zone) => (
          <option key={zone} value={zone}>
            {zone.replaceAll("_", " ")}
          </option>
        ))}
      </select>
      {value !== here ? (
        <Button variant="link" className="w-fit text-sm" onClick={() => onChange(here)}>
          {t.form.timezoneHere}
        </Button>
      ) : null}
    </div>
  );
}

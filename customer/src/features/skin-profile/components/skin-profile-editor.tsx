"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, Sparkles, type LucideIcon } from "lucide-react";
import { type FormEvent, type ReactNode, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { CONCERN_ICONS, PREFERENCE_ICONS, SKIN_TYPE_ICONS } from "@/features/skin-profile/components/skin-icons";
import { useSaveSkinProfile } from "@/features/skin-profile/hooks/use-skin-profile";
import {
  AGE_RANGES,
  MAX_SELECTIONS,
  PRODUCT_PREFERENCES,
  SKIN_PROFILE_STEPS,
  ageRangeLabel,
  firstStepWithError,
  preferenceLabel,
  skinProfileChanges,
  skinProfileFormValues,
  skinProfileSaveProblem,
  skinProfileSchema,
  validateStep,
  type SkinProfileField,
  type SkinProfileFormValues,
} from "@/features/skin-profile/lib/skin-profile";
import { fieldErrorsOf } from "@/features/auth/schemas/auth.schema";
import { notifySuccess } from "@/lib/notify";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import type { SkinProfile, SkinProfileOptions } from "@/types/skin-profile";

type Errors = Partial<Record<SkinProfileField, string>>;

const STEP_NAMES = ["Skin type", "Goals", "Concerns"];

const focusRing = "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-500";

interface SkinProfileEditorProps {
  profile: SkinProfile;
  options: SkinProfileOptions;
  initialStep?: number;
  /** Called after a successful save, or when there was nothing to save. */
  onDone: (saved: boolean) => void;
  /** Leaves the editor without saving. */
  onCancel: () => void;
}

/** The app's three-step skin quiz; every answer is checked against the backend's rules before it is sent. */
export function SkinProfileEditor({ profile, options, initialStep = 0, onDone, onCancel }: SkinProfileEditorProps) {
  const client = useQueryClient();
  const save = useSaveSkinProfile();
  const [values, setValues] = useState<SkinProfileFormValues>(() => skinProfileFormValues(profile, options));
  const [step, setStep] = useState(initialStep);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);

  const editing = profile.exists;
  const last = SKIN_PROFILE_STEPS.length - 1;
  const current = SKIN_PROFILE_STEPS[step] ?? SKIN_PROFILE_STEPS[0]!;
  const reachable = (index: number) =>
    index <= step || Array.from({ length: index }, (_, prior) => prior).every((prior) => Object.keys(validateStep(prior, values)).length === 0);

  const goTo = (index: number) => {
    setStep(index);
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  const set = <K extends SkinProfileField>(field: K, value: SkinProfileFormValues[K]) => {
    setValues((existing) => ({ ...existing, [field]: value }));
    if (errors[field]) setErrors((existing) => ({ ...existing, [field]: undefined }));
  };

  const toggle = (field: "beautyGoalIds" | "concernIds", id: string) => {
    const selected = values[field];
    set(field, selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]);
  };

  const onContinue = () => {
    const stepErrors = validateStep(step, values);
    if (Object.keys(stepErrors).length > 0) {
      setErrors((existing) => ({ ...existing, ...stepErrors }));
      setAnnouncement(Object.values(stepErrors)[0] ?? "Please answer this step to continue.");
      return;
    }
    goTo(step + 1);
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (save.isPending) return;
    if (!editing && step < last) {
      onContinue();
      return;
    }
    const parsed = skinProfileSchema.safeParse(values);
    if (!parsed.success) {
      const fieldErrors = fieldErrorsOf<SkinProfileField>(parsed.error);
      setErrors(fieldErrors);
      setAnnouncement(Object.values(fieldErrors)[0] ?? "Please review your answers.");
      goTo(firstStepWithError(fieldErrors));
      return;
    }
    setErrors({});
    setFormError(undefined);

    const callbacks = {
      onSuccess: () => {
        setAnnouncement("Your skin profile was saved.");
        notifySuccess("Skin profile saved", "We'll use it to personalise your ORÈ CARE experience.");
        onDone(true);
      },
      onError: (error: unknown) => {
        const problem = skinProfileSaveProblem(error);
        setErrors(problem.fields);
        setFormError(problem.message);
        setAnnouncement(problem.message);
        if (problem.reload === "options") void client.invalidateQueries({ queryKey: queryKeys.skinProfileOptions() });
        if (problem.reload === "profile") void client.invalidateQueries({ queryKey: queryKeys.customer.skinProfile() });
        if (Object.keys(problem.fields).length > 0) goTo(firstStepWithError(problem.fields));
      },
    };

    if (editing) {
      const changes = skinProfileChanges(profile, parsed.data);
      if (Object.keys(changes).length === 0) {
        setAnnouncement("No changes to save.");
        onDone(false);
        return;
      }
      setAnnouncement("Saving your skin profile…");
      save.mutate({ mode: "update", input: changes }, callbacks);
    } else {
      setAnnouncement("Saving your skin profile…");
      save.mutate({ mode: "create", input: parsed.data }, callbacks);
    }
  };

  const errorId = (field: SkinProfileField) => `skin-${field}-error`;
  const fieldError = (field: SkinProfileField) =>
    errors[field] ? (
      <p id={errorId(field)} role="alert" className="text-sm font-semibold text-danger">
        {errors[field]}
      </p>
    ) : null;

  const saveLabel = editing ? "Save changes" : "Save skin profile";

  return (
    <form noValidate onSubmit={onSubmit} aria-labelledby="skin-step-title" className="grid items-start gap-8 lg:grid-cols-12">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <div className="flex min-w-0 flex-col gap-6 lg:col-span-8">
        <nav aria-label="Skin profile steps" className="flex flex-col gap-3">
          <ol className="grid grid-cols-3 gap-2">
            {STEP_NAMES.map((name, index) => {
              const active = index === step;
              const done = index < step || (editing && !active);
              return (
                <li key={name}>
                  <button
                    type="button"
                    onClick={() => goTo(index)}
                    disabled={!reachable(index) || active}
                    aria-current={active ? "step" : undefined}
                    aria-label={`Step ${index + 1}: ${name}`}
                    className="group flex w-full flex-col gap-2 rounded-xs text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-500 disabled:cursor-default"
                  >
                    <span
                      aria-hidden="true"
                      className={cn("h-1.5 w-full rounded-full transition-colors", active || index < step ? "bg-brand-600" : "bg-lavender-strong")}
                    />
                    <span
                      className={cn(
                        "flex items-center gap-1.5 text-xs font-semibold sm:text-sm",
                        active ? "text-brand-700" : done ? "text-ink-soft group-enabled:group-hover:text-brand-700" : "text-subtle",
                      )}
                    >
                      {name}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <header className="flex flex-col gap-1.5">
          <p className="text-xs font-bold tracking-[0.14em] text-brand-600 uppercase">
            Step {step + 1} of {SKIN_PROFILE_STEPS.length}
          </p>
          <h2 id="skin-step-title" ref={headingRef} tabIndex={-1} className="text-2xl font-bold tracking-tight text-ink outline-none sm:text-3xl">
            {current.title}
          </h2>
          <p className="text-[0.9375rem] text-muted">{current.description}</p>
        </header>

        {formError ? <Alert tone="danger">{formError}</Alert> : null}

        {step === 0 ? (
          <fieldset aria-describedby={errors.skinTypeId ? errorId("skinTypeId") : undefined} className="flex flex-col gap-3">
            <legend className="sr-only">Skin type</legend>
            {fieldError("skinTypeId")}
            <div className="grid gap-3 sm:grid-cols-2">
              {options.skinTypes.map((option) => (
                <OptionCard
                  key={option.id}
                  type="radio"
                  name="skinTypeId"
                  checked={values.skinTypeId === option.id}
                  onChange={() => set("skinTypeId", option.id)}
                  icon={SKIN_TYPE_ICONS[option.code] ?? Sparkles}
                  title={option.name}
                  description={option.description}
                />
              ))}
            </div>
          </fieldset>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-7">
            <fieldset aria-describedby={errors.ageRange ? errorId("ageRange") : undefined} className="flex flex-col gap-3">
              <legend className="mb-3 text-xs font-bold tracking-[0.14em] text-muted uppercase">Your age range</legend>
              <div className="grid grid-cols-3 gap-2.5 sm:max-w-md">
                {AGE_RANGES.map((option) => {
                  const checked = values.ageRange === option.value;
                  return (
                    <label
                      key={option.value}
                      className={cn(
                        "relative flex h-13 cursor-pointer items-center justify-center rounded-full border text-[0.9375rem] font-semibold transition-colors",
                        focusRing,
                        checked
                          ? "border-brand-600 bg-brand-600 text-white shadow-glow"
                          : "border-line-strong bg-surface text-ink-soft hover:border-brand-300",
                      )}
                    >
                      <input
                        type="radio"
                        name="ageRange"
                        value={option.value}
                        checked={checked}
                        onChange={() => set("ageRange", option.value)}
                        className="sr-only"
                      />
                      {option.label}
                    </label>
                  );
                })}
              </div>
              {fieldError("ageRange")}
            </fieldset>

            <fieldset aria-describedby={errors.productPreference ? errorId("productPreference") : undefined} className="flex flex-col gap-3">
              <legend className="mb-3 text-xs font-bold tracking-[0.14em] text-muted uppercase">Product preference</legend>
              <div className="grid gap-3 xl:grid-cols-3">
                {PRODUCT_PREFERENCES.map((option) => (
                  <OptionCard
                    key={option.value}
                    type="radio"
                    name="productPreference"
                    checked={values.productPreference === option.value}
                    onChange={() => set("productPreference", option.value)}
                    icon={PREFERENCE_ICONS[option.value]}
                    title={option.label}
                    description={option.description}
                  />
                ))}
              </div>
              {fieldError("productPreference")}
            </fieldset>

            <fieldset aria-describedby={cn("skin-goals-hint", errors.beautyGoalIds && errorId("beautyGoalIds"))} className="flex flex-col gap-3">
              <legend className="mb-1 text-xs font-bold tracking-[0.14em] text-muted uppercase">Beauty goals</legend>
              <p id="skin-goals-hint" className="text-sm text-muted">
                Optional. Choose as many as you like, up to {MAX_SELECTIONS}.
              </p>
              <div className="flex flex-wrap gap-2.5">
                {options.goals.map((goal) => {
                  const checked = values.beautyGoalIds.includes(goal.id);
                  const full = !checked && values.beautyGoalIds.length >= MAX_SELECTIONS;
                  return (
                    <label
                      key={goal.id}
                      className={cn(
                        "relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-colors",
                        focusRing,
                        checked
                          ? "border-brand-600 bg-brand-600 text-white shadow-glow"
                          : "border-line-strong bg-surface text-ink-soft hover:border-brand-300 hover:text-brand-700",
                        full && "cursor-not-allowed opacity-50",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={full}
                        onChange={() => toggle("beautyGoalIds", goal.id)}
                        className="sr-only"
                      />
                      {checked ? <Check aria-hidden="true" className="size-4" /> : null}
                      {goal.name}
                    </label>
                  );
                })}
              </div>
              {fieldError("beautyGoalIds")}
            </fieldset>
          </div>
        ) : null}

        {step === 2 ? (
          <fieldset aria-describedby={cn("skin-concerns-hint", errors.concernIds && errorId("concernIds"))} className="flex flex-col gap-3">
            <legend className="sr-only">Skin concerns</legend>
            <p id="skin-concerns-hint" className="text-sm text-muted">
              Optional. {values.concernIds.length > 0 ? `${values.concernIds.length} selected, ` : ""}up to {MAX_SELECTIONS}.
            </p>
            {fieldError("concernIds")}
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
              {options.concerns.map((concern) => {
                const checked = values.concernIds.includes(concern.id);
                return (
                  <OptionCard
                    key={concern.id}
                    type="checkbox"
                    layout="tile"
                    checked={checked}
                    disabled={!checked && values.concernIds.length >= MAX_SELECTIONS}
                    onChange={() => toggle("concernIds", concern.id)}
                    icon={CONCERN_ICONS[concern.code] ?? Sparkles}
                    title={concern.name}
                    description={concern.description}
                  />
                );
              })}
            </div>
          </fieldset>
        ) : null}

        <div className="flex flex-col-reverse gap-3 border-t border-line pt-5 sm:flex-row sm:items-center">
          {step > 0 ? (
            <Button variant="ghost" onClick={() => goTo(step - 1)} className="sm:mr-auto">
              <ArrowLeft aria-hidden="true" />
              Back
            </Button>
          ) : (
            <Button
              variant="ghost"
              onClick={() => {
                if (!save.isPending) onCancel();
              }}
              aria-disabled={save.isPending || undefined}
              className="sm:mr-auto"
            >
              Cancel
            </Button>
          )}
          {editing && step < last ? (
            <Button variant="secondary" size="lg" onClick={onContinue}>
              Next: {STEP_NAMES[step + 1]}
              <ArrowRight aria-hidden="true" />
            </Button>
          ) : null}
          {/* Distinct keys: reusing the clicked Continue node as the submit button would submit the form on that same click. */}
          {editing || step === last ? (
            <Button key="submit" type="submit" size="lg" aria-disabled={save.isPending || undefined} aria-busy={save.isPending || undefined}>
              {save.isPending ? <Spinner /> : null}
              {save.isPending ? "Saving…" : saveLabel}
            </Button>
          ) : (
            <Button key="continue" size="lg" onClick={onContinue}>
              Continue
              <ArrowRight aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      <aside aria-labelledby="skin-selection-title" className="hidden lg:col-span-4 lg:block lg:sticky lg:top-28">
        <SelectionSummary values={values} options={options} />
      </aside>
    </form>
  );
}

interface OptionCardProps {
  type: "radio" | "checkbox";
  name?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  icon: LucideIcon;
  title: string;
  description: string | null;
  /** `row` for the stacked skin type and preference lists, `tile` for the concern grid. */
  layout?: "row" | "tile";
}

/** A whole-card radio or checkbox: the native input keeps arrow keys, Space and screen readers working. */
function OptionCard({ type, name, checked, disabled, onChange, icon: Icon, title, description, layout = "row" }: OptionCardProps) {
  return (
    <label
      className={cn(
        "relative flex h-full cursor-pointer gap-3.5 rounded-card border-2 p-4 transition-[background-color,border-color,box-shadow]",
        focusRing,
        layout === "tile" ? "flex-col" : "items-center",
        checked ? "border-brand-500 bg-lavender shadow-soft" : "border-line bg-surface hover:border-brand-200",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      <input type={type} name={name} checked={checked} disabled={disabled} onChange={onChange} className="sr-only" />
      <span
        aria-hidden="true"
        className={cn(
          "flex shrink-0 items-center justify-center rounded-full",
          layout === "tile" ? "size-12" : "size-12 sm:size-14",
          checked ? "bg-brand-gradient text-white" : "bg-lavender text-brand-600",
        )}
      >
        <Icon className="size-5.5" />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className={cn("font-bold break-words hyphens-auto text-ink", layout === "tile" && "text-sm leading-snug sm:text-[0.9375rem]")}>{title}</span>
        {description ? <span className="line-clamp-2 text-[0.8125rem] text-muted">{description}</span> : null}
      </span>
      {checked ? (
        <span aria-hidden="true" className="absolute top-3 right-3 flex size-5 items-center justify-center rounded-full bg-brand-600 text-white">
          <Check strokeWidth={3} className="size-3" />
        </span>
      ) : null}
    </label>
  );
}

/** Desktop side panel: the answers so far, so customers see their profile take shape. */
function SelectionSummary({ values, options }: { values: SkinProfileFormValues; options: SkinProfileOptions }) {
  const skinType = options.skinTypes.find((option) => option.id === values.skinTypeId);
  const goals = options.goals.filter((goal) => values.beautyGoalIds.includes(goal.id));
  const concerns = options.concerns.filter((concern) => values.concernIds.includes(concern.id));

  const row = (term: string, children: ReactNode) => (
    <div className="flex flex-col gap-1 border-b border-white/15 py-3 last:border-0 last:pb-0">
      <dt className="text-[0.6875rem] font-bold tracking-[0.14em] text-white/70 uppercase">{term}</dt>
      <dd className="text-sm font-semibold text-white">{children}</dd>
    </div>
  );
  const none = <span className="font-normal text-white/60">Not chosen yet</span>;

  return (
    <div className="relative isolate flex flex-col gap-4 overflow-hidden rounded-panel bg-brand-gradient-deep p-6 text-white shadow-glow">
      <span aria-hidden="true" className="absolute -top-16 -right-12 -z-10 size-48 rounded-full bg-white/10 blur-2xl" />
      <h2 id="skin-selection-title" className="font-display text-2xl leading-tight font-semibold">
        Your answers
      </h2>
      <dl className="flex flex-col">
        {row("Skin type", skinType?.name ?? none)}
        {row("Age range", values.ageRange ? ageRangeLabel(values.ageRange) : none)}
        {row("Product preference", values.productPreference ? preferenceLabel(values.productPreference) : none)}
        {row("Beauty goals", goals.length > 0 ? goals.map((goal) => goal.name).join(", ") : none)}
        {row("Skin concerns", concerns.length > 0 ? concerns.map((concern) => concern.name).join(", ") : none)}
      </dl>
    </div>
  );
}

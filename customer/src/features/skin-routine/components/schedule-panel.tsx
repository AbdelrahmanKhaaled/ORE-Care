"use client";

import { type FormEvent, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { TimezoneField } from "@/features/skin-profile/components/question-field";
import { Panel } from "@/features/skin-profile/components/skin-profile-summary";
import { routineError, useRoutineLanguage, useSaveSchedule } from "@/features/skin-routine/hooks/use-routine";
import { allSteps, canAddDay, weekdayName } from "@/features/skin-routine/lib/routine";
import { cn } from "@/lib/utils";
import type { Routine } from "@/types/routine";

/** Times, days of products with a limited frequency, and reminders. Nothing is chosen for the customer. */
export function SchedulePanel({ routine, onSaved }: { routine: Routine; onSaved: () => void }) {
  const { r, locale, text } = useRoutineLanguage();
  const save = useSaveSchedule(routine);
  const [morning, setMorning] = useState(routine.schedule.morningTime ?? "");
  const [evening, setEvening] = useState(routine.schedule.eveningTime ?? "");
  const [timezone, setTimezone] = useState(routine.schedule.timezone ?? "");
  const [reminders, setReminders] = useState(routine.schedule.remindersEnabled);
  const limited = allSteps(routine).filter((step) => step.product && step.canChooseDays && step.usage);
  const [days, setDays] = useState<Record<string, number[]>>(() => Object.fromEntries(limited.map((step) => [step.id, step.scheduledDays ?? []])));
  const underReview = routine.state.status === "NEEDS_REVIEW";
  const canRemind = Boolean((morning || evening) && timezone);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(
      { morningTime: morning || null, eveningTime: evening || null, timezone: timezone || null, remindersEnabled: reminders && canRemind && !underReview, steps: limited.map((step) => ({ stepId: step.id, days: days[step.id] ?? [] })) },
      { onSuccess: onSaved },
    );
  };

  return (
    <Panel id="routine-schedule" title={r.schedule}>
      <p className="text-sm text-muted">{r.scheduleText}</p>
      <form onSubmit={submit} className="flex flex-col gap-5">
        <div className="grid gap-5 sm:grid-cols-2">
          {([["morning", r.morningTime, morning, setMorning], ["evening", r.eveningTime, evening, setEvening]] as const).map(([key, label, value, set]) => (
            <div key={key} className="flex flex-col gap-2">
              <label htmlFor={`routine-${key}-time`} className="text-sm font-semibold text-ink">{label}</label>
              <Input id={`routine-${key}-time`} type="time" value={value} onChange={(event) => set(event.target.value)} />
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="routine-timezone" className="text-sm font-semibold text-ink">{r.timezone}</label>
          <TimezoneField id="routine-timezone" value={timezone} onChange={setTimezone} />
        </div>
        {limited.map((step) => {
          const product = step.product!;
          const usage = step.usage!;
          const chosen = days[step.id] ?? [];
          return (
            <fieldset key={step.id} className="flex min-w-0 flex-col gap-2">
              <legend className="mb-2 text-sm font-semibold text-ink">{r.days((locale === "ar" ? product.nameAr : product.nameEn) || product.name)}</legend>
              <p className="text-xs text-muted">{text(step, "name")} · {usage.maxUsesPerWeek !== null ? r.weekly(usage.maxUsesPerWeek) : r.frequency[usage.frequency!]}</p>
              <div className="flex flex-wrap gap-2">
                {[0, 1, 2, 3, 4, 5, 6].map((day) => {
                  const checked = chosen.includes(day);
                  const allowed = canAddDay(usage, chosen, day);
                  return (
                    <label
                      key={day}
                      className={cn(
                        "cursor-pointer rounded-full border px-4 py-2 text-sm font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-500",
                        checked ? "border-brand-600 bg-lavender text-brand-700" : "border-line-strong bg-surface text-ink-soft",
                        !allowed && "cursor-not-allowed opacity-50",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        aria-label={weekdayName(day, locale)}
                        checked={checked}
                        disabled={!allowed}
                        onChange={() => setDays({ ...days, [step.id]: checked ? chosen.filter((other) => other !== day) : [...chosen, day].sort() })}
                      />
                      <span aria-hidden="true">{weekdayName(day, locale, "short")}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
        <div className="flex flex-col gap-1">
          <Checkbox id="routine-reminders" label={r.reminders} checked={reminders && canRemind} disabled={!canRemind || underReview} onChange={(event) => setReminders(event.target.checked)} aria-describedby="routine-reminders-hint" />
          <p id="routine-reminders-hint" className="text-xs text-muted">{underReview ? r.remindersPaused : canRemind ? null : r.remindersNeed}</p>
        </div>
        {save.isError ? <Alert tone="danger">{routineError(save.error, r)}</Alert> : null}
        <Button type="submit" variant="secondary" className="w-fit" loading={save.isPending}>{r.saveSchedule}</Button>
      </form>
    </Panel>
  );
}

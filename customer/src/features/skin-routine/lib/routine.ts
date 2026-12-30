import type { Routine, RoutineStep, UsageFrequency } from "@/types/routine";

export const ROUTINE_PATH = "/account/routine";

/** 0 is Sunday. 4 January 2026 was one. */
export const weekdayName = (day: number, locale: "en" | "ar", width: "short" | "long" = "long") =>
  new Intl.DateTimeFormat(locale === "ar" ? "ar-SA-u-ca-gregory" : "en", { weekday: width, timeZone: "UTC" }).format(new Date(Date.UTC(2026, 0, 4 + day)));

/** Whether a day can still be chosen without using the product more often than approved. The server checks again. */
export function canAddDay(step: { frequency: UsageFrequency | null; maxUsesPerWeek: number | null }, days: readonly number[], day: number): boolean {
  if (days.includes(day)) return true;
  if (step.frequency === "EVERY_OTHER_DAY") return !days.includes((day + 1) % 7) && !days.includes((day + 6) % 7);
  return step.maxUsesPerWeek !== null && days.length < step.maxUsesPerWeek;
}

export const allSteps = (routine: Routine): RoutineStep[] => routine.periods.flatMap((period) => period.steps);

/** Products to buy, once each. */
export function productsToBuy(routine: Routine, requiredOnly = false): string[] {
  return [...new Set(allSteps(routine).flatMap((step) => ((!requiredOnly || step.isRequired) && step.product && !step.isOwned && step.product.availability === "IN_STOCK" ? [step.product.id] : [])))];
}

"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ROUTINE_COPY, type RoutineCopy } from "@/features/skin-routine/copy";
import { useSkinLanguage } from "@/features/skin-profile/language";
import { queryKeys } from "@/lib/query-keys";
import * as service from "@/services/routine.service";
import { useAuthStore } from "@/stores/auth.store";
import { isApiError } from "@/types/api-error";
import type { CurrentRoutine, Routine, RoutineCartChoice, ScheduleInput, SwapScope } from "@/types/routine";

export function useRoutineLanguage() {
  const language = useSkinLanguage();
  // The time tells two routines of the same day apart.
  const time = new Intl.DateTimeFormat(language.locale === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { timeStyle: "short" });
  return { ...language, r: ROUTINE_COPY[language.locale], dateTime: (value: string) => `${language.date(value)}${language.locale === "ar" ? "، " : ", "}${time.format(new Date(value))}` };
}

export function useCurrentRoutine() {
  const enabled = useAuthStore((state) => state.status === "authenticated");
  // Prices, stock and approvals can change at any time, so opening the page always asks again.
  return useQuery({ queryKey: queryKeys.customer.routine(), queryFn: service.getCurrentRoutine, enabled, staleTime: 0 });
}
export function useRoutineHistory() {
  return useQuery({ queryKey: queryKeys.customer.routineList(), queryFn: service.getRoutines });
}
export function useEarlierRoutine(id: string) {
  return useQuery({ queryKey: queryKeys.customer.routineById(id), queryFn: () => service.getRoutine(id) });
}
export function useAlternatives(routineId: string, stepId: string) {
  return useQuery({ queryKey: queryKeys.customer.routineAlternatives(routineId, stepId), queryFn: () => service.getAlternatives(routineId, stepId), staleTime: 0, gcTime: 0 });
}

/** Every change answers with the routine now in use; anything that fails may mean the screen is outdated. */
function useRoutineChange<TInput>(mutationFn: (input: TInput) => Promise<Routine | null>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (routine) => {
      if (routine) client.setQueryData<CurrentRoutine>(queryKeys.customer.routine(), (current) => (current ? { ...current, routine } : current));
      void client.invalidateQueries({ queryKey: queryKeys.customer.routineList() });
      // No longer the one in use: what is cached about it shows it as it was.
      client.removeQueries({ queryKey: queryKeys.customer.routineDetails() });
    },
    onError: () => client.invalidateQueries({ queryKey: queryKeys.customer.routines() }),
  });
}

export function useGenerateRoutine() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: service.generateRoutine,
    onSuccess: ({ routine }) => {
      if (routine) client.setQueryData<CurrentRoutine>(queryKeys.customer.routine(), { routine, readiness: { canGenerate: true, reasons: [] } });
      else void client.invalidateQueries({ queryKey: queryKeys.customer.routine() });
      void client.invalidateQueries({ queryKey: queryKeys.customer.routineList() });
      client.removeQueries({ queryKey: queryKeys.customer.routineDetails() });
    },
  });
}
export const useReplaceStep = (routine: Routine, stepId: string) =>
  useRoutineChange(({ productId, applyTo }: { productId: string; applyTo: SwapScope }) => service.replaceStep(routine.id, stepId, { expectedVersion: routine.version, productId, applyTo }));
export const useSaveSchedule = (routine: Routine) => useRoutineChange((input: Omit<ScheduleInput, "expectedVersion">) => service.saveSchedule(routine.id, { ...input, expectedVersion: routine.version }));
export const useActivateRoutine = () => useRoutineChange((routine: Routine) => service.activateRoutine(routine.id, routine.version));

export function useDeleteRoutine() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: service.deleteRoutine,
    onSuccess: async (_, id) => {
      client.removeQueries({ queryKey: queryKeys.customer.routineById(id) });
      await Promise.all([client.invalidateQueries({ queryKey: queryKeys.customer.routine() }), client.invalidateQueries({ queryKey: queryKeys.customer.routineList() })]);
    },
  });
}

export function useAddRoutineToCart() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...choice }: { id: string } & RoutineCartChoice) => service.addRoutineToCart(id, choice),
    onSuccess: ({ cart }) => {
      client.setQueryData(queryKeys.customer.cart(), cart);
      void client.invalidateQueries({ queryKey: queryKeys.customer.checkoutPreviewAll() });
    },
    onError: () => client.invalidateQueries({ queryKey: queryKeys.customer.routine() }),
  });
}

/** What went wrong, in words the customer can act on. */
export function routineError(error: unknown, r: RoutineCopy): string {
  if (!isApiError(error)) return r.errors.failed;
  const reason = (error.details as { reason?: string } | undefined)?.reason;
  if (reason === "STALE_VERSION" || reason === "ROUTINE_NOT_ACTIVE") return r.errors.stale;
  if (reason === "ROUTINE_OUTDATED") return r.errors.outdated;
  if (reason === "ROUTINE_NEEDS_REVIEW") return r.errors.review;
  if (reason === "ALTERNATIVE_NOT_AVAILABLE") return r.errors.unavailable;
  if (reason === "FEATURE_NOT_AVAILABLE") return r.errors.notReleased;
  if (reason === "ROUTINE_LIMIT") return r.errors.limit;
  if (error.status === 0) return r.errors.offline;
  if (error.status === 404) return r.errors.notFound;
  return r.errors.failed;
}

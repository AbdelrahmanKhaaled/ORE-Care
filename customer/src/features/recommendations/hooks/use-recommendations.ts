"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { queryKeys } from "@/lib/query-keys";
import * as service from "@/services/recommendations.service";
import { useAuthStore } from "@/stores/auth.store";
import type { Features, SectionKey } from "@/types/recommendations";

/** Short, so a product just looked at shows up; each answer is one context for counting. */
const STALE_MS = 30_000;

/** What has been released. Until that is known, and whenever it cannot be asked, `data` is undefined: nothing is released. */
export const useFeatures = () => useQuery({ queryKey: queryKeys.features(), queryFn: service.getFeatures, staleTime: 5 * 60_000 });
export const useFeature = (feature: keyof Features) => useFeatures().data?.[feature] === true;

/** Null until the session has been checked, so a customer is never first asked about as a guest. */
function useViewer() {
  const status = useAuthStore((state) => state.status);
  return status === "authenticated" || status === "anonymous" ? status : null;
}

export function useHomeSections() {
  const viewer = useViewer();
  return useQuery({ queryKey: queryKeys.customer.homeSections(viewer), queryFn: () => service.getHomeSections(), enabled: viewer !== null, staleTime: STALE_MS });
}
export function useProductSections(productId: string) {
  const viewer = useViewer();
  return useQuery({ queryKey: queryKeys.customer.productSections(viewer, productId), queryFn: () => service.getProductSections(productId, 8), enabled: viewer !== null, staleTime: STALE_MS });
}
export function useSection(section: SectionKey) {
  const viewer = useViewer();
  return useQuery({ queryKey: queryKeys.customer.section(viewer, section), queryFn: () => service.getSection(section), enabled: viewer === "authenticated", staleTime: STALE_MS });
}

export const useNotInterested = () => useMutation({ mutationFn: ({ productId, hidden }: { productId: string; hidden: boolean }) => service.setNotInterested(productId, hidden) });

export function useClearHistory() {
  const client = useQueryClient();
  return useMutation({ mutationFn: service.clearHistory, onSuccess: () => client.resetQueries({ queryKey: queryKeys.customer.recommendations() }) });
}

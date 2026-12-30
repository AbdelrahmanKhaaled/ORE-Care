"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { RECOMMENDATION_LIMIT, SKIN_ANALYSIS_HISTORY_LIMIT } from "@/features/skin-analysis/lib/skin-analysis";
import { queryKeys } from "@/lib/query-keys";
import { getRecommendations, getSkinAnalysis, listSkinAnalyses, startSkinAnalysis } from "@/services/skin-analysis.service";
import { useAuthStore } from "@/stores/auth.store";
import { isApiError } from "@/types/api-error";

function useAuthenticated() {
  return useAuthStore((state) => state.status === "authenticated");
}

/** `GET /skin-analysis`: the latest analyses, newest first. */
export function useSkinAnalyses() {
  const authenticated = useAuthenticated();
  return useQuery({
    queryKey: queryKeys.customer.skinAnalysisList(),
    queryFn: () => listSkinAnalyses(SKIN_ANALYSIS_HISTORY_LIMIT),
    enabled: authenticated,
  });
}

/** `GET /skin-analysis/:id`; a missing, foreign or malformed id is final, so it isn't retried. */
export function useSkinAnalysis(id: string | null) {
  const authenticated = useAuthenticated();
  return useQuery({
    queryKey: queryKeys.customer.skinAnalysis(id ?? ""),
    queryFn: () => getSkinAnalysis(id as string),
    enabled: authenticated && Boolean(id),
    retry: (count, error) => (isApiError(error) && (error.status === 404 || error.status === 422) ? false : count < 1),
  });
}

/** `GET /recommendations`: based on the current answers, never on an analysis. */
export function useRecommendations(enabled: boolean) {
  const authenticated = useAuthenticated();
  return useQuery({
    queryKey: queryKeys.customer.recommendations(),
    queryFn: () => getRecommendations(RECOMMENDATION_LIMIT),
    enabled: authenticated && enabled,
  });
}

/** `POST /skin-analysis`: a summary of the current answers. */
export function useStartSkinAnalysis() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: startSkinAnalysis,
    onSuccess: (analysis) => {
      client.setQueryData(queryKeys.customer.skinAnalysis(analysis.id), analysis);
      void client.invalidateQueries({ queryKey: queryKeys.customer.skinAnalysisList() });
    },
  });
}

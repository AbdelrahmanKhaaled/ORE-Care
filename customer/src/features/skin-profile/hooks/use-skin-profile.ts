"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { clearSkinProgress } from "@/features/skin-profile/lib/questionnaire";
import { queryKeys } from "@/lib/query-keys";
import * as service from "@/services/skin-profile.service";
import { useAuthStore } from "@/stores/auth.store";
import type { OwnedProducts, OwnedProductUsage } from "@/types/skin-profile";

const useAuthenticated = () => useAuthStore((state) => state.status === "authenticated");

/** `GET /skin-profile/details`, only once the session is confirmed so guests never request it. */
export function useSkinProfile() {
  return useQuery({ queryKey: queryKeys.customer.skinProfile(), queryFn: service.getSkinProfile, enabled: useAuthenticated() });
}

/** The published questions; they rarely change. */
export function useQuestionnaire() {
  return useQuery({ queryKey: queryKeys.skinQuestionnaire(), queryFn: service.getQuestionnaire, staleTime: 5 * 60_000 });
}

export function useSubmitAnswers() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: service.submitAnswers,
    onSuccess: (profile) => {
      client.setQueryData(queryKeys.customer.skinProfile(), profile);
      void client.invalidateQueries({ queryKey: queryKeys.customer.recommendations() });
      void client.invalidateQueries({ queryKey: queryKeys.customer.routines() });
    },
  });
}

export function useIngredientSearch(search: string) {
  const term = search.trim();
  return useQuery({
    queryKey: queryKeys.ingredientSearch(term),
    queryFn: () => service.searchIngredients(term),
    enabled: term.length >= 2,
    staleTime: 5 * 60_000,
  });
}

export function useOwnedProducts() {
  return useQuery({ queryKey: queryKeys.customer.ownedProducts(), queryFn: service.getOwnedProducts, enabled: useAuthenticated() });
}

export function useOwnedProductSuggestions() {
  return useQuery({ queryKey: queryKeys.customer.ownedProductSuggestions(), queryFn: service.getOwnedProductSuggestions, enabled: useAuthenticated() });
}

export function useChangeOwnedProduct() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ productId, usage }: { productId: string; usage: OwnedProductUsage | null }): Promise<OwnedProducts> =>
      usage ? service.saveOwnedProduct(productId, usage) : service.removeOwnedProduct(productId),
    onSuccess: (owned) => {
      client.setQueryData(queryKeys.customer.ownedProducts(), owned);
      void client.invalidateQueries({ queryKey: queryKeys.customer.ownedProductSuggestions() });
      void client.invalidateQueries({ queryKey: queryKeys.customer.routines() });
    },
  });
}

export function useSkinPrivacy() {
  return useQuery({ queryKey: queryKeys.customer.skinPrivacy(), queryFn: service.getSkinPrivacy, enabled: useAuthenticated() });
}

export function useSetPersonalization() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ granted, noticeVersion }: { granted: boolean; noticeVersion: string }) => service.setPersonalization(granted, noticeVersion),
    onSuccess: (privacy) => {
      client.setQueryData(queryKeys.customer.skinPrivacy(), privacy);
      void client.resetQueries({ queryKey: queryKeys.customer.recommendations() });
      void client.resetQueries({ queryKey: queryKeys.customer.routines() });
    },
  });
}

export function useDeleteSkinData() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: service.deleteSkinData,
    onSuccess: async () => {
      clearSkinProgress();
      // Nothing that was just deleted may stay on screen.
      for (const queryKey of [queryKeys.customer.skinAnalyses(), queryKeys.customer.recommendations(), queryKeys.customer.ownedProducts(), queryKeys.customer.routines()]) {
        client.removeQueries({ queryKey });
      }
      await client.resetQueries({ queryKey: queryKeys.customer.skinProfile() });
    },
  });
}

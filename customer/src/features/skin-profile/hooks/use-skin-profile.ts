"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { queryKeys } from "@/lib/query-keys";
import { createSkinProfile, getSkinProfile, getSkinProfileOptions, updateSkinProfile } from "@/services/skin-profile.service";
import { useAuthStore } from "@/stores/auth.store";
import type { SkinProfileInput, SkinProfileUpdate } from "@/types/skin-profile";

/** `GET /skin-profile`, only once the session is confirmed so guests never request it. */
export function useSkinProfile() {
  const authenticated = useAuthStore((state) => state.status === "authenticated");
  return useQuery({
    queryKey: queryKeys.customer.skinProfile(),
    queryFn: getSkinProfile,
    enabled: authenticated,
  });
}

/** Skin types, concerns and goals; master data that rarely changes. */
export function useSkinProfileOptions() {
  return useQuery({
    queryKey: queryKeys.skinProfileOptions(),
    queryFn: getSkinProfileOptions,
    staleTime: 30 * 60_000,
  });
}

type SaveVariables = { mode: "create"; input: SkinProfileInput } | { mode: "update"; input: SkinProfileUpdate };

/** Not optimistic: the backend validates every choice, so the cache changes only once it accepts. */
export function useSaveSkinProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (variables: SaveVariables) =>
      variables.mode === "create" ? createSkinProfile(variables.input) : updateSkinProfile(variables.input),
    onSuccess: (profile) => {
      client.setQueryData(queryKeys.customer.skinProfile(), profile);
    },
  });
}

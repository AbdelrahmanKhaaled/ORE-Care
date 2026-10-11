"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { queryKeys } from "@/lib/query-keys";
import { getMyProfile, updateMyProfile } from "@/services/users.service";
import { useAuthStore } from "@/stores/auth.store";
import type { ProfileUpdateInput } from "@/types/auth";

/** `GET /users/me`, only once the session is confirmed so guests never request it. */
export function useProfile() {
  const authenticated = useAuthStore((state) => state.status === "authenticated");
  return useQuery({
    queryKey: queryKeys.customer.profile(),
    queryFn: getMyProfile,
    enabled: authenticated,
  });
}

/** Not optimistic: the backend can refuse (e.g. a taken email), so the cache changes only once it accepts. */
export function useUpdateProfile() {
  const client = useQueryClient();
  const updateUser = useAuthStore((state) => state.updateUser);
  return useMutation({
    mutationFn: (input: ProfileUpdateInput) => updateMyProfile(input),
    onSuccess: (profile) => {
      client.setQueryData(queryKeys.customer.profile(), profile);
      updateUser({ fullName: profile.fullName, email: profile.email });
    },
  });
}

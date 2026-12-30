"use client";

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";

import { clearSkinProgress } from "@/features/skin-profile/lib/questionnaire";
import { queryKeys } from "@/lib/query-keys";
import { endSession } from "@/services/api";
import { useAuthStore } from "@/stores/auth.store";
import { isApiError } from "@/types/api-error";

const MAX_RETRIES = 2;

/** Client errors (4xx) are deterministic, so only network failures and 5xx are retried. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (isApiError(error) && error.status >= 400 && error.status < 500) return false;
  return failureCount < MAX_RETRIES;
}

/** A 401 that reaches React Query means the axios refresh already failed, so the session is over. */
export function handleGlobalError(error: unknown) {
  if (!isApiError(error) || error.status !== 401) return;
  if (useAuthStore.getState().status !== "authenticated") return;
  void endSession();
}

export function createQueryClient() {
  return new QueryClient({
    queryCache: new QueryCache({ onError: handleGlobalError }),
    mutationCache: new MutationCache({ onError: handleGlobalError }),
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        gcTime: 5 * 60_000,
        retry: shouldRetry,
        retryDelay: (attempt) => Math.min(1_000 * 2 ** attempt, 8_000),
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);

  // Signed-in data never outlives the session.
  useEffect(
    () =>
      useAuthStore.subscribe((state, previous) => {
        if (state.status === "anonymous" && previous.status !== "anonymous") {
          client.removeQueries({ queryKey: queryKeys.customer.all });
          clearSkinProgress();
        }
      }),
    [client],
  );

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

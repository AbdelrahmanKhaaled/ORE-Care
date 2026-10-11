"use client";

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";

import { adminKeys } from "@/lib/query-keys";
import { endSession } from "@/services/api";
import { useAuthStore } from "@/stores/auth.store";
import { isApiError } from "@/types/api-error";

const MAX_RETRIES = 2;

/** Client errors (4xx) are deterministic, so only network failures and 5xx are retried. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (isApiError(error) && error.status >= 400 && error.status < 500) return false;
  return failureCount < MAX_RETRIES;
}

/**
 * A 401 here means the axios refresh already failed, so the session is over.
 * A 403 for an ADMIN usually means a permission was revoked elsewhere, so the
 * admin's own permissions are re-read and the UI hides what they lost.
 */
function handleGlobalError(client: QueryClient, error: unknown, failedKey?: readonly unknown[]) {
  if (!isApiError(error)) return;
  const { status, user } = useAuthStore.getState();
  if (status !== "authenticated") return;

  if (error.status === 401) {
    void endSession();
    return;
  }

  const isOwnPermissionsQuery = failedKey?.[0] === adminKeys.me.all[0] && failedKey?.[1] === adminKeys.me.all[1];
  if (error.status === 403 && user?.role === "ADMIN" && !isOwnPermissionsQuery) {
    void client.invalidateQueries({ queryKey: adminKeys.me.all });
  }
}

export function createQueryClient() {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (error, query) => handleGlobalError(client, error, query.queryKey) }),
    mutationCache: new MutationCache({
      onError: (error) => handleGlobalError(client, error),
      // Every successful admin write adds an audit entry.
      onSuccess: () => void client.invalidateQueries({ queryKey: adminKeys.audit.all }),
    }),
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
  return client;
}

export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);

  useEffect(
    () =>
      useAuthStore.subscribe((state, previous) => {
        if (state.status === "anonymous" && previous.status !== "anonymous") {
          client.clear();
        }
      }),
    [client],
  );

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

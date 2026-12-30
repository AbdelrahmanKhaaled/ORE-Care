import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";

import { publicEnv } from "@/lib/env";
import { useAuthStore } from "@/stores/auth.store";
import { ApiError, isApiError } from "@/types/api-error";
import type { LoginResult } from "@/types/auth";

interface RetriableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

export const api = axios.create({
  baseURL: publicEnv.NEXT_PUBLIC_API_URL,
  headers: { Accept: "application/json" },
});

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.set("Authorization", `Bearer ${token}`);
  }
  return config;
});

let refreshInFlight: Promise<string | null> | null = null;

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const config = error.config as RetriableConfig | undefined;
    if (!error.response) {
      throw new ApiError("Unable to reach the ORÈ CARE API", 0, "NETWORK_ERROR");
    }
    if (error.response.status !== 401 || !config || config._retry) {
      throw ApiError.fromBody(error.response.status, error.response.data);
    }

    config._retry = true;
    const nextToken = await refreshAccessToken();
    if (!nextToken) {
      throw ApiError.fromBody(401, error.response.data);
    }

    config.headers.set("Authorization", `Bearer ${nextToken}`);
    return api(config);
  },
);

/**
 * Calls the same-origin refresh route, which rotates the httpOnly cookie.
 * A revoked or expired session (401/403) signs the user out; a network failure is
 * rethrown untouched so a flaky connection never ends a valid session.
 */
export async function refreshAccessToken(): Promise<string | null> {
  if (!refreshInFlight) {
    const startedAt = signOuts;
    refreshInFlight = restoreSession()
      .then((session) => {
        if (startedAt !== signOuts) return null;
        if (!session) {
          useAuthStore.getState().clearSession();
          return null;
        }
        useAuthStore.getState().setSession(session.user, session.accessToken);
        return session.accessToken;
      })
      .catch((error: unknown) => {
        if (isSessionRejected(error)) {
          useAuthStore.getState().clearSession();
          return null;
        }
        throw error;
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

/** First-load restore used by `AuthProvider` and the shell's "try again" button. */
export async function bootstrapSession(): Promise<void> {
  const store = useAuthStore.getState();
  if (store.status === "unavailable") store.markRestoring();

  const startedAt = signOuts;
  try {
    const session = await restoreSession();
    if (startedAt !== signOuts) return;
    if (session) store.setSession(session.user, session.accessToken);
    else store.clearSession();
  } catch (error) {
    if (isSessionRejected(error)) store.clearSession();
    else store.markUnavailable();
  }
}

let endSessionInFlight: Promise<void> | null = null;
/** Counts sign-outs, so a renewal that was already on its way cannot sign the user in again. */
let signOuts = 0;

/** Ends the session everywhere: clears the refresh cookie first so the route proxy lets `/login` render. */
export function endSession(): Promise<void> {
  if (!endSessionInFlight) {
    signOuts += 1;
    endSessionInFlight = fetch("/api/auth/logout", { method: "POST", keepalive: true })
      .then(() => undefined, () => undefined)
      .finally(() => {
        useAuthStore.getState().clearSession();
        endSessionInFlight = null;
      });
  }
  return endSessionInFlight;
}

function isSessionRejected(error: unknown): boolean {
  return isApiError(error) && (error.status === 401 || error.status === 403);
}

let sessionInFlight: Promise<LoginResult | null> | null = null;

/** One in-flight restore so React Strict Mode cannot rotate the refresh token twice. */
export function restoreSession(): Promise<LoginResult | null> {
  if (!sessionInFlight) {
    sessionInFlight = fetchSession().finally(() => {
      sessionInFlight = null;
    });
  }
  return sessionInFlight;
}

async function fetchSession(): Promise<LoginResult | null> {
  // The renewal replaces the cookie, so it has to finish even when the page is left.
  const response = await fetch("/api/auth/session", { method: "GET", cache: "no-store", keepalive: true });
  if (response.status === 204 || response.status === 401) return null;

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !isLoginResult(body)) {
    throw ApiError.fromBody(response.status, body);
  }
  return body.data;
}

function isLoginResult(value: unknown): value is { success: true; data: LoginResult } {
  if (typeof value !== "object" || value === null || !("data" in value)) return false;
  const data = value.data;
  return (
    typeof data === "object" &&
    data !== null &&
    "accessToken" in data &&
    typeof data.accessToken === "string" &&
    "user" in data &&
    typeof data.user === "object" &&
    data.user !== null
  );
}

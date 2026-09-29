import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";

import { publicEnv } from "@/lib/env";
import { useAuthStore } from "@/stores/auth.store";
import { ApiError } from "@/types/api-error";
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
    if (error.response?.status !== 401 || !config || config._retry) {
      throw ApiError.fromBody(error.response?.status ?? 0, error.response?.data ?? error.message);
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

/** Calls the same-origin refresh route, which rotates the httpOnly cookie. */
export async function refreshAccessToken(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = restoreSession()
      .then((session) => {
        if (!session) {
          useAuthStore.getState().clearSession();
          return null;
        }
        useAuthStore.getState().setSession(session.user, session.accessToken);
        return session.accessToken;
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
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
  const response = await fetch("/api/auth/session", { method: "GET", cache: "no-store" });
  if (response.status === 401) return null;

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

import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";

import { publicEnv } from "@/lib/env";
import { useAuthStore } from "@/stores/auth.store";
import { ApiError, NETWORK_ERROR_MESSAGE, isApiError } from "@/types/api-error";
import type { CustomerSession } from "@/types/auth";

interface RetriableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

/** Browser client for the ORÈ CARE API. Every feature module calls the backend through this instance. */
export const api = axios.create({
  baseURL: publicEnv.NEXT_PUBLIC_API_URL,
  headers: { Accept: "application/json" },
  timeout: 15_000,
});

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.set("Authorization", `Bearer ${token}`);
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const config = error.config as RetriableConfig | undefined;
    if (!error.response) {
      throw new ApiError(NETWORK_ERROR_MESSAGE, 0, "NETWORK_ERROR");
    }
    // Only an authenticated request can be rescued by a refresh; a guest 401 is a real answer.
    const hadToken = Boolean(config?.headers?.get?.("Authorization"));
    if (error.response.status !== 401 || !config || config._retry || !hadToken) {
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

/** Unwraps the `{ success, data }` envelope. */
export function unwrap<TData>(body: unknown): TData {
  if (typeof body === "object" && body !== null && "data" in body) {
    return (body as { data: TData }).data;
  }
  throw new ApiError("Unexpected response from ORÈ CARE", 500, "INVALID_RESPONSE");
}

let refreshInFlight: Promise<string | null> | null = null;

/**
 * Rotates the httpOnly cookie through the same-origin session route after an expired access token.
 * A revoked session (401/403) or a cookie removed by another tab signs the customer out everywhere;
 * a network failure is rethrown untouched so a flaky connection never ends a valid session.
 * Concurrent 401s share one refresh.
 */
export function refreshAccessToken(): Promise<string | null> {
  if (!refreshInFlight) {
    const startedAt = signOuts;
    refreshInFlight = restoreSession()
      .then((session) => {
        if (startedAt !== signOuts) return null;
        if (!session) {
          endLocalSession();
          return null;
        }
        useAuthStore.getState().setSession(session.user, session.accessToken);
        return session.accessToken;
      })
      .catch((error: unknown) => {
        if (isSessionRejected(error)) {
          endLocalSession();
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

/** First-load restore used by `AuthProvider` and the "try again" action. */
export async function bootstrapSession(): Promise<void> {
  const store = useAuthStore.getState();
  if (store.status === "unavailable") store.markRestoring();

  // On a slow connection the customer can sign in before this answers. The late answer must not undo that.
  const startedAt = signOuts;
  const changedMeanwhile = () => useAuthStore.getState().status === "authenticated" || startedAt !== signOuts;
  try {
    const session = await restoreSession();
    if (changedMeanwhile()) return;
    if (session) store.setSession(session.user, session.accessToken);
    else store.clearSession();
  } catch (error) {
    if (changedMeanwhile()) return;
    if (isSessionRejected(error)) endLocalSession();
    else store.markUnavailable();
  }
}

let endSessionInFlight: Promise<void> | null = null;
/** Counts sign-outs, so a renewal that was already on its way cannot sign the user in again. */
let signOuts = 0;

/** Ends the session everywhere: the cookie is cleared server-side before local state is dropped. */
export function endSession(): Promise<void> {
  if (!endSessionInFlight) {
    signOuts += 1;
    endSessionInFlight = fetch("/api/auth/logout", { method: "POST", keepalive: true })
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        endLocalSession();
        endSessionInFlight = null;
      });
  }
  return endSessionInFlight;
}

function isSessionRejected(error: unknown): boolean {
  return isApiError(error) && (error.status === 401 || error.status === 403);
}

const AUTH_CHANNEL = "ore-care:auth";
const SESSION_LOCK = "ore-care:session";
/** Access tokens live 15 minutes, so a tab hidden for longer than this re-checks the session. */
export const SESSION_RECHECK_AFTER_MS = 5 * 60_000;

interface AuthMessage {
  type: "signed-out";
}

let authChannel: BroadcastChannel | null | undefined;

function getAuthChannel(): BroadcastChannel | null {
  if (authChannel === undefined) {
    authChannel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(AUTH_CHANNEL);
  }
  return authChannel;
}

/** Drops this tab's session and tells the other tabs; only tokens never leave memory. */
function endLocalSession() {
  const { status, clearSession } = useAuthStore.getState();
  clearSession();
  if (status !== "anonymous") getAuthChannel()?.postMessage({ type: "signed-out" } satisfies AuthMessage);
}

let lastConfirmedAt = 0;

/**
 * Keeps every tab in step with the shared refresh cookie: a sign-out or revocation seen in one
 * tab clears the others, and a tab returning after a while re-checks the session. Receivers only
 * clear local state, so a message can never bounce back into another broadcast or request.
 */
export function watchSessionAcrossTabs(): () => void {
  if (typeof window === "undefined") return () => undefined;

  const channel = getAuthChannel();
  const onMessage = (event: MessageEvent<AuthMessage>) => {
    if (event.data?.type !== "signed-out") return;
    const { status, clearSession } = useAuthStore.getState();
    if (status === "authenticated" || status === "unavailable") clearSession();
  };
  const onVisible = () => {
    if (document.visibilityState !== "visible") return;
    if (useAuthStore.getState().status !== "authenticated") return;
    if (Date.now() - lastConfirmedAt < SESSION_RECHECK_AFTER_MS) return;
    refreshAccessToken().catch(() => undefined);
  };

  if (useAuthStore.getState().accessToken) lastConfirmedAt = Date.now();
  const unsubscribe = useAuthStore.subscribe((state, previous) => {
    if (state.accessToken && state.accessToken !== previous.accessToken) lastConfirmedAt = Date.now();
  });
  channel?.addEventListener("message", onMessage);
  document.addEventListener("visibilitychange", onVisible);

  return () => {
    unsubscribe();
    channel?.removeEventListener("message", onMessage);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/**
 * Tabs share one refresh cookie and the backend revokes every session when a rotated token is
 * replayed, so restores are serialised across tabs; each waits and then sends the latest cookie.
 */
async function withSessionLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (!locks) return task();
  return await locks.request(SESSION_LOCK, task);
}

let sessionInFlight: Promise<CustomerSession | null> | null = null;

/** One in-flight restore so React Strict Mode cannot rotate the refresh token twice. */
export function restoreSession(): Promise<CustomerSession | null> {
  if (!sessionInFlight) {
    sessionInFlight = withSessionLock(fetchSession).finally(() => {
      sessionInFlight = null;
    });
  }
  return sessionInFlight;
}

async function fetchSession(): Promise<CustomerSession | null> {
  let response: Response;
  try {
    // The renewal replaces the cookie, so it has to finish even when the page is left.
    response = await fetch("/api/auth/session", { method: "GET", cache: "no-store", keepalive: true });
  } catch {
    throw new ApiError(NETWORK_ERROR_MESSAGE, 0, "NETWORK_ERROR");
  }
  if (response.status === 204) return null;

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !isSessionBody(body)) {
    throw ApiError.fromBody(response.status, body);
  }
  return body.data;
}

export function isSessionBody(value: unknown): value is { success: true; data: CustomerSession } {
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

import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { handleGlobalError } from "@/providers/query-provider";
import {
  SESSION_RECHECK_AFTER_MS,
  api,
  bootstrapSession,
  endSession,
  refreshAccessToken,
  watchSessionAcrossTabs,
} from "@/services/api";
import { useAuthStore } from "@/stores/auth.store";
import { customerUser, jsonResponse } from "@/test/utils";
import { ApiError } from "@/types/api-error";

/** Records what this tab broadcasts; delivery between channels is asynchronous and would leak across tests. */
function spyOnBroadcasts() {
  return vi.spyOn(BroadcastChannel.prototype, "postMessage");
}

/** A second BroadcastChannel stands in for another open tab. */
function openOtherTab() {
  const channel = new BroadcastChannel("ore-care:auth");
  return {
    send: (data: unknown) => channel.postMessage(data),
    close: () => channel.close(),
  };
}

/** Minimal Web Locks stand-in: requests for the same lock run one after another. */
function installFakeLocks() {
  let tail: Promise<unknown> = Promise.resolve();
  const request = vi.fn((_name: string, task: () => Promise<unknown>) => {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  });
  Object.defineProperty(navigator, "locks", { value: { request }, configurable: true });
  return request;
}

function removeFakeLocks() {
  Reflect.deleteProperty(navigator, "locks");
}

type Handler = (config: InternalAxiosRequestConfig) => { status: number; data: unknown } | "network";

function useAdapter(handler: Handler) {
  const adapter = vi.fn(async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
    const result = handler(config);
    if (result === "network") {
      throw new AxiosError("Network Error", AxiosError.ERR_NETWORK, config);
    }
    const response: AxiosResponse = { data: result.data, status: result.status, statusText: "", headers: {}, config };
    if (result.status >= 400) {
      throw new AxiosError("Request failed", AxiosError.ERR_BAD_REQUEST, config, null, response);
    }
    return response;
  });
  api.defaults.adapter = adapter;
  return adapter;
}

const sessionBody = (accessToken: string) => ({ success: true, data: { user: customerUser, accessToken } });

describe("api client", () => {
  const originalAdapter = api.defaults.adapter;

  beforeEach(() => {
    useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "expired-token" });
  });

  afterEach(() => {
    api.defaults.adapter = originalAdapter;
    vi.unstubAllGlobals();
  });

  it("attaches the in-memory access token", async () => {
    const adapter = useAdapter(() => ({ status: 200, data: { success: true, data: {} } }));
    await api.get("/users/me");
    expect(adapter.mock.calls[0]?.[0].headers.get("Authorization")).toBe("Bearer expired-token");
  });

  it("refreshes an expired access token once and retries the request", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(sessionBody("fresh-token")));
    vi.stubGlobal("fetch", fetchMock);
    const adapter = useAdapter((config) =>
      config.headers.get("Authorization") === "Bearer fresh-token"
        ? { status: 200, data: { success: true, data: { ok: true } } }
        : { status: 401, data: { success: false, message: "Token has expired" } },
    );

    const response = await api.get("/users/me");

    expect(response.data).toEqual({ success: true, data: { ok: true } });
    expect(adapter).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/session", expect.objectContaining({ method: "GET" }));
    expect(useAuthStore.getState().accessToken).toBe("fresh-token");
  });

  it("shares one refresh between concurrent 401 responses", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(sessionBody("fresh-token")));
    vi.stubGlobal("fetch", fetchMock);
    useAdapter((config) =>
      config.headers.get("Authorization") === "Bearer fresh-token"
        ? { status: 200, data: { success: true, data: {} } }
        : { status: 401, data: { success: false, message: "Token has expired" } },
    );

    await Promise.all([api.get("/a"), api.get("/b"), api.get("/c")]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("takes the cross-tab session lock once for concurrent 401 responses", async () => {
    const request = installFakeLocks();
    const fetchMock = vi.fn(async () => jsonResponse(sessionBody("fresh-token")));
    vi.stubGlobal("fetch", fetchMock);
    useAdapter((config) =>
      config.headers.get("Authorization") === "Bearer fresh-token"
        ? { status: 200, data: { success: true, data: {} } }
        : { status: 401, data: { success: false, message: "Token has expired" } },
    );

    try {
      await Promise.all([api.get("/a"), api.get("/b"), api.get("/c")]);
    } finally {
      removeFakeLocks();
    }

    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith("ore-care:session", expect.any(Function));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("signs the customer out when the refresh token is rejected", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: false, message: "Invalid refresh token." }, 401)));
    useAdapter(() => ({ status: 401, data: { success: false, message: "Token has expired" } }));

    await expect(api.get("/users/me")).rejects.toMatchObject({ status: 401 });
    expect(useAuthStore.getState()).toMatchObject({ status: "anonymous", accessToken: null, user: null });
  });

  it("detects a session revoked elsewhere on the next API request without looping", async () => {
    const broadcasts = spyOnBroadcasts();
    const fetchMock = vi.fn(async () =>
      jsonResponse({ success: false, message: "Compromised refresh token detected. All sessions revoked." }, 401),
    );
    vi.stubGlobal("fetch", fetchMock);
    const adapter = useAdapter(() => ({ status: 401, data: { success: false, message: "Token has expired" } }));

    const error = await api.get("/orders").catch((caught: unknown) => caught);
    handleGlobalError(error);

    expect(error).toMatchObject({ status: 401 });
    expect(useAuthStore.getState()).toMatchObject({ status: "anonymous", accessToken: null, user: null });
    expect(adapter).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalledWith("/api/auth/logout", expect.anything());
    expect(broadcasts).toHaveBeenCalledTimes(1);
    expect(broadcasts).toHaveBeenCalledWith({ type: "signed-out" });
    broadcasts.mockRestore();
  });

  it("keeps the customer signed in after a successful refresh without alerting other tabs", async () => {
    const broadcasts = spyOnBroadcasts();
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(sessionBody("fresh-token"))));

    await expect(refreshAccessToken()).resolves.toBe("fresh-token");

    expect(useAuthStore.getState()).toMatchObject({ status: "authenticated", accessToken: "fresh-token" });
    expect(broadcasts).not.toHaveBeenCalled();
    broadcasts.mockRestore();
  });

  it("does not retry a guest request that the API rejects with 401", async () => {
    useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const adapter = useAdapter(() => ({ status: 401, data: { success: false, message: "Authentication required" } }));

    await expect(api.get("/users/me")).rejects.toBeInstanceOf(ApiError);
    expect(adapter).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps a network failure to a friendly ApiError without ending the session", async () => {
    useAdapter(() => "network");
    await expect(api.get("/users/me")).rejects.toMatchObject({ status: 0, code: "NETWORK_ERROR" });
    expect(useAuthStore.getState().status).toBe("authenticated");
  });

  it("keeps the session when the refresh route is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: false, code: "NETWORK_ERROR" }, 503)));
    await expect(refreshAccessToken()).rejects.toMatchObject({ status: 503 });
    expect(useAuthStore.getState().status).toBe("authenticated");
  });
});

describe("session lifecycle", () => {
  beforeEach(() => {
    useAuthStore.setState({ status: "unknown", user: null, accessToken: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("restores a session from the refresh cookie", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(sessionBody("restored-token"))));
    await bootstrapSession();
    expect(useAuthStore.getState()).toMatchObject({ status: "authenticated", accessToken: "restored-token" });
  });

  it("treats 204 (no cookie) as a guest", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    await bootstrapSession();
    expect(useAuthStore.getState().status).toBe("anonymous");
  });

  it.each([
    ["no session", () => new Response(null, { status: 204 })],
    ["a rejected session", () => jsonResponse({ success: false, message: "Unauthorized" }, 401)],
    ["an unreachable API", () => jsonResponse({ success: false, code: "NETWORK_ERROR" }, 503)],
  ])("keeps a customer who signed in before the first check answered with %s", async (_, answer) => {
    let release = () => undefined as void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { release = () => resolve(answer()); })));
    const restoring = bootstrapSession();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    const { user } = sessionBody("new-token").data;
    useAuthStore.getState().setSession(user, "new-token");
    release();
    await restoring;
    expect(useAuthStore.getState()).toMatchObject({ status: "authenticated", accessToken: "new-token" });
  });

  it("treats a 403 (staff account) as a guest", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: false, message: "Forbidden" }, 403)));
    await bootstrapSession();
    expect(useAuthStore.getState().status).toBe("anonymous");
  });

  it("marks the session unavailable when the API is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: false, code: "NETWORK_ERROR" }, 503)));
    await bootstrapSession();
    expect(useAuthStore.getState().status).toBe("unavailable");
  });

  it("signs out a session whose refresh cookie was revoked and tells the other tabs", async () => {
    const broadcasts = spyOnBroadcasts();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ success: false, message: "Refresh token has been revoked." }, 401)),
    );

    await bootstrapSession();

    expect(useAuthStore.getState()).toMatchObject({ status: "anonymous", accessToken: null, user: null });
    expect(broadcasts).toHaveBeenCalledWith({ type: "signed-out" });
    broadcasts.mockRestore();
  });

  it("treats a first visit without a session as a quiet guest", async () => {
    const broadcasts = spyOnBroadcasts();
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await bootstrapSession();
    handleGlobalError(new ApiError("Authentication required", 401));

    expect(useAuthStore.getState().status).toBe("anonymous");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(broadcasts).not.toHaveBeenCalled();
    broadcasts.mockRestore();
  });

  it("logs out through the same-origin route and clears local state even if it fails", async () => {
    useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
    const fetchMock = vi.fn(async () => {
      throw new TypeError("offline");
    });
    vi.stubGlobal("fetch", fetchMock);

    await endSession();

    expect(fetchMock).toHaveBeenCalledWith("/api/auth/logout", { method: "POST", keepalive: true });
    expect(useAuthStore.getState()).toMatchObject({ status: "anonymous", accessToken: null });
  });

  it("lets a renewal finish when the page is left", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(sessionBody("token")));
    vi.stubGlobal("fetch", fetchMock);
    await bootstrapSession();
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/session", { method: "GET", cache: "no-store", keepalive: true });
  });

  it.each([
    ["the first check", bootstrapSession],
    ["a renewal", refreshAccessToken],
  ])("stays signed out when the answer to %s arrives after signing out", async (_, renew) => {
    let answer: (response: Response) => void = () => undefined;
    vi.stubGlobal("fetch", vi.fn((url: string) =>
      url.endsWith("/logout") ? Promise.resolve(jsonResponse({ success: true })) : new Promise<Response>((resolve) => (answer = resolve)),
    ));
    const renewing = renew();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await endSession();
    answer(jsonResponse(sessionBody("late-token")));
    await renewing;

    expect(useAuthStore.getState()).toMatchObject({ status: "anonymous", accessToken: null });
  });

  it("keeps the session when the page aborts a request or a renewal", async () => {
    useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new DOMException("The operation was aborted.", "AbortError");
    }));
    const aborted = new AbortController();
    aborted.abort();

    await expect(api.get("/orders", { signal: aborted.signal })).rejects.toBeInstanceOf(ApiError);
    await expect(refreshAccessToken()).rejects.toMatchObject({ code: "NETWORK_ERROR" });

    expect(useAuthStore.getState()).toMatchObject({ status: "authenticated", accessToken: "token" });
  });
});

describe("session across tabs", () => {
  let stopWatching: () => void = () => undefined;

  beforeEach(() => {
    useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
    stopWatching = watchSessionAcrossTabs();
  });

  afterEach(() => {
    stopWatching();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    removeFakeLocks();
  });

  it("clears this tab when another tab signs out", async () => {
    const otherTab = openOtherTab();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    otherTab.send({ type: "signed-out" });

    await vi.waitFor(() =>
      expect(useAuthStore.getState()).toMatchObject({ status: "anonymous", accessToken: null, user: null }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    otherTab.close();
  });

  it("lets an in-progress first load settle instead of reacting to another tab", async () => {
    useAuthStore.setState({ status: "unknown", user: null, accessToken: null });
    const otherTab = openOtherTab();

    otherTab.send({ type: "signed-out" });
    otherTab.send({ type: "something-else" });

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(useAuthStore.getState().status).toBe("unknown");
    otherTab.close();
  });

  it("re-checks the session when a tab returns after a while and signs out if it was revoked", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ success: false, message: "Refresh token has been revoked." }, 401));
    vi.stubGlobal("fetch", fetchMock);

    document.dispatchEvent(new Event("visibilitychange"));
    expect(fetchMock).not.toHaveBeenCalled();

    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + SESSION_RECHECK_AFTER_MS + 1);
    document.dispatchEvent(new Event("visibilitychange"));

    await vi.waitFor(() => expect(useAuthStore.getState().status).toBe("anonymous"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the session when the re-check cannot reach the API", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ success: false, code: "NETWORK_ERROR" }, 503)));
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + SESSION_RECHECK_AFTER_MS + 1);

    document.dispatchEvent(new Event("visibilitychange"));

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(useAuthStore.getState()).toMatchObject({ status: "authenticated", accessToken: "token" });
  });

  it("never lets two tabs rotate the refresh cookie at the same time", async () => {
    installFakeLocks();
    let active = 0;
    let maxActive = 0;
    let issued = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 10));
        active -= 1;
        issued += 1;
        return jsonResponse(sessionBody(`token-${issued}`));
      }),
    );
    vi.resetModules();
    const otherTabModule = await import("@/services/api");

    const [thisTab, otherTab] = await Promise.all([refreshAccessToken(), otherTabModule.refreshAccessToken()]);

    expect(maxActive).toBe(1);
    expect(new Set([thisTab, otherTab])).toEqual(new Set(["token-1", "token-2"]));
  });
});

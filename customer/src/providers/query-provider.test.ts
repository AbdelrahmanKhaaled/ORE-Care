import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createQueryClient, handleGlobalError, shouldRetry } from "@/providers/query-provider";
import { useAuthStore } from "@/stores/auth.store";
import { customerUser, jsonResponse } from "@/test/utils";
import { ApiError } from "@/types/api-error";

describe("query error handling", () => {
  beforeEach(() => {
    useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("ends the session when a 401 survives the refresh attempt", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ success: true, data: { loggedOut: true } }));
    vi.stubGlobal("fetch", fetchMock);

    handleGlobalError(new ApiError("Token has expired", 401));

    await vi.waitFor(() => expect(useAuthStore.getState().status).toBe("anonymous"));
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/logout", { method: "POST", keepalive: true });
  });

  it("ignores other errors", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    handleGlobalError(new ApiError("Not found", 404));
    handleGlobalError(new Error("boom"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAuthStore.getState().status).toBe("authenticated");
  });

  it("only retries network and server failures", () => {
    expect(shouldRetry(0, new ApiError("Bad request", 400))).toBe(false);
    expect(shouldRetry(0, new ApiError("Unauthorized", 401))).toBe(false);
    expect(shouldRetry(0, new ApiError("Offline", 0))).toBe(true);
    expect(shouldRetry(1, new ApiError("Server", 500))).toBe(true);
    expect(shouldRetry(2, new ApiError("Server", 500))).toBe(false);
  });

  it("runs the global handler for failed queries", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ success: true, data: {} }));
    vi.stubGlobal("fetch", fetchMock);
    const client = createQueryClient();

    await client
      .fetchQuery({ queryKey: ["customer", "x"], queryFn: () => Promise.reject(new ApiError("Expired", 401)) })
      .catch(() => undefined);

    await vi.waitFor(() => expect(useAuthStore.getState().status).toBe("anonymous"));
  });
});

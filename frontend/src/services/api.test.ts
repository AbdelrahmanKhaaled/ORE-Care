import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { bootstrapSession, endSession, refreshAccessToken } from "@/services/api";
import { useAuthStore } from "@/stores/auth.store";
import type { AdminUser } from "@/types/auth";

const user: AdminUser = { id: "admin-1", fullName: "Admin", email: "admin@example.com", phoneE164: "", role: "ADMIN", status: "ACTIVE", avatarUrl: null };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const session = (accessToken: string) => json({ success: true, data: { user, accessToken } });

describe("dashboard session", () => {
  beforeEach(() => useAuthStore.getState().setSession(user, "token"));
  afterEach(() => vi.unstubAllGlobals());

  it("lets a renewal finish when the page is left", async () => {
    const fetchMock = vi.fn(async () => session("fresh"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(refreshAccessToken()).resolves.toBe("fresh");
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/session", { method: "GET", cache: "no-store", keepalive: true });
  });

  it.each([
    ["the first check", bootstrapSession],
    ["a renewal", refreshAccessToken],
  ])("stays signed out when the answer to %s arrives after signing out", async (_, renew) => {
    let answer: (response: Response) => void = () => undefined;
    vi.stubGlobal("fetch", vi.fn((url: string) =>
      url.endsWith("/logout") ? Promise.resolve(json({ success: true })) : new Promise<Response>((resolve) => (answer = resolve)),
    ));
    const renewing = renew();
    await endSession();
    answer(session("late"));
    await renewing;
    expect(useAuthStore.getState().accessToken).toBeNull();
  });

  it("ends the session only when the renewal is rejected, not when it cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ success: false, code: "NETWORK_ERROR" }, 503)));
    await expect(refreshAccessToken()).rejects.toMatchObject({ status: 503 });
    expect(useAuthStore.getState().accessToken).toBe("token");

    vi.stubGlobal("fetch", vi.fn(async () => json({ success: false }, 401)));
    await expect(refreshAccessToken()).resolves.toBeNull();
    expect(useAuthStore.getState().accessToken).toBeNull();
  });
});

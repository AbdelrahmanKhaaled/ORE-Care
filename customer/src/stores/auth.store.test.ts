import { beforeEach, describe, expect, it } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { customerUser } from "@/test/utils";

describe("auth store", () => {
  beforeEach(() => {
    useAuthStore.setState({ status: "unknown", user: null, accessToken: null });
  });

  it("starts unknown until the session is checked", () => {
    expect(useAuthStore.getState().status).toBe("unknown");
  });

  it("stores the session in memory and clears it on sign-out", () => {
    useAuthStore.getState().setSession(customerUser, "access-1");
    expect(useAuthStore.getState()).toMatchObject({ status: "authenticated", user: customerUser, accessToken: "access-1" });

    useAuthStore.getState().clearSession();
    expect(useAuthStore.getState()).toMatchObject({ status: "anonymous", user: null, accessToken: null });
  });

  it("drops the access token but keeps the user when the API is unreachable", () => {
    useAuthStore.getState().setSession(customerUser, "access-1");
    useAuthStore.getState().markUnavailable();
    expect(useAuthStore.getState()).toMatchObject({ status: "unavailable", accessToken: null, user: customerUser });
  });

  it("patches the signed-in user", () => {
    useAuthStore.getState().setSession(customerUser, "access-1");
    useAuthStore.getState().updateUser({ fullName: "Nour H." });
    expect(useAuthStore.getState().user?.fullName).toBe("Nour H.");
  });

  it("never persists tokens to web storage", () => {
    useAuthStore.getState().setSession(customerUser, "secret-access-token");
    const stored = [...Object.values(window.localStorage), ...Object.values(window.sessionStorage)].join("|");
    expect(stored).not.toContain("secret-access-token");
  });
});

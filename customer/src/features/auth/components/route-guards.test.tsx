import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { customerUser } from "@/test/utils";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/account" }));

const { GuestGate, RequireAuth } = await import("@/features/auth/components/route-guards");

beforeEach(() => {
  router.replace.mockReset();
  window.history.replaceState(null, "", "/account");
});

afterEach(cleanup);

function renderProtected() {
  return render(
    <RequireAuth fallback={<p>Checking session</p>}>
      <p>Private account data</p>
    </RequireAuth>,
  );
}

describe("RequireAuth", () => {
  it("shows the fallback while the session is unknown", () => {
    useAuthStore.setState({ status: "unknown", user: null, accessToken: null });
    renderProtected();
    expect(screen.getByText("Checking session")).toBeTruthy();
    expect(screen.queryByText("Private account data")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("redirects guests to sign-in and never renders protected content", () => {
    useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
    renderProtected();
    expect(screen.queryByText("Private account data")).toBeNull();
    expect(router.replace).toHaveBeenCalledWith("/login?next=%2Faccount");
  });

  it("renders protected content for a signed-in customer", () => {
    useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
    renderProtected();
    expect(screen.getByText("Private account data")).toBeTruthy();
  });

  it("offers a retry instead of signing out when the API is unreachable", () => {
    useAuthStore.setState({ status: "unavailable", user: null, accessToken: null });
    renderProtected();
    expect(screen.getByText("We couldn't confirm your session")).toBeTruthy();
    expect(screen.queryByText("Private account data")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("redirects as soon as the session ends", () => {
    useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
    renderProtected();
    act(() => useAuthStore.getState().clearSession());
    expect(screen.queryByText("Private account data")).toBeNull();
    expect(router.replace).toHaveBeenCalledWith("/login?next=%2Faccount");
  });
});

describe("GuestGate", () => {
  it("leaves guests on the sign-in page", () => {
    useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
    render(<GuestGate>Sign-in form</GuestGate>);
    expect(screen.getByText("Sign-in form")).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("sends a signed-in customer to their destination", () => {
    window.history.replaceState(null, "", "/login?next=%2Faccount%3Ftab%3Dorders");
    useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
    render(<GuestGate>Sign-in form</GuestGate>);
    expect(router.replace).toHaveBeenCalledWith("/account?tab=orders");
  });

  it.each(["%2F%09%2Fevil.example", "%2F%0A%2Fevil.example", "%2F%5Cevil.example", "https%3A%2F%2Fevil.example"])(
    "ignores an off-site destination (%s)",
    (next) => {
      window.history.replaceState(null, "", `/login?next=${next}`);
      useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
      render(<GuestGate>Sign-in form</GuestGate>);
      expect(router.replace).toHaveBeenCalledWith("/account");
    },
  );
});

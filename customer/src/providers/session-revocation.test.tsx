import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { queryKeys } from "@/lib/query-keys";
import { useAuthStore } from "@/stores/auth.store";
import { customerUser, jsonResponse } from "@/test/utils";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/orders" }));

const { RequireAuth } = await import("@/features/auth/components/route-guards");
const { QueryProvider } = await import("@/providers/query-provider");
const { AuthProvider } = await import("@/providers/auth-provider");
const { refreshAccessToken } = await import("@/services/api");

let client: QueryClient | undefined;

function keepClient(value: QueryClient) {
  client = value;
}

function CaptureClient() {
  const queryClient = useQueryClient();
  useEffect(() => keepClient(queryClient), [queryClient]);
  return null;
}

function renderProtectedOrders() {
  return render(
    <QueryProvider>
      <CaptureClient />
      <RequireAuth fallback={<p>Checking session</p>}>
        <p>Your orders</p>
      </RequireAuth>
    </QueryProvider>,
  );
}

beforeEach(() => {
  router.replace.mockReset();
  window.history.replaceState(null, "", "/orders?tab=past");
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("session revocation on a protected page", () => {
  it("drops cached customer data and sends the customer to sign-in with a safe next path", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ success: false, message: "Refresh token has been revoked." }, 401)),
    );
    renderProtectedOrders();
    expect(screen.getByText("Your orders")).toBeTruthy();
    act(() => client?.setQueryData(queryKeys.customer.profile(), customerUser));

    await act(async () => {
      await refreshAccessToken();
    });

    expect(screen.queryByText("Your orders")).toBeNull();
    expect(client?.getQueryData(queryKeys.customer.profile())).toBeUndefined();
    expect(router.replace).toHaveBeenCalledWith("/login?next=%2Forders%3Ftab%3Dpast");
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it("redirects when another tab reports the sign-out", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    render(
      <AuthProvider>
        <QueryProvider>
          <RequireAuth fallback={<p>Checking session</p>}>
            <p>Your orders</p>
          </RequireAuth>
        </QueryProvider>
      </AuthProvider>,
    );
    useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
    const otherTab = new BroadcastChannel("ore-care:auth");

    otherTab.postMessage({ type: "signed-out" });

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login?next=%2Forders%3Ftab%3Dpast"));
    expect(screen.queryByText("Your orders")).toBeNull();
    otherTab.close();
  });
});

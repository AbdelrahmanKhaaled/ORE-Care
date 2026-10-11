import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { Can } from "@/components/shared/can";
import { adminKeys } from "@/lib/query-keys";
import { createQueryClient } from "@/providers/query-provider";
import { getMyPermissions } from "@/services/api/permissions.api";
import { ApiError } from "@/types/api-error";
import { renderWithPermissions, seedMyPermissions, TEST_USER_ID } from "@/test/render-with-permissions";
import { usePermissionSync } from "./use-my-permissions";

vi.mock("@/services/api/permissions.api", () => ({
  getMyPermissions: vi.fn(() => new Promise(() => undefined)),
}));
vi.mock("@/services/api", () => ({ endSession: vi.fn() }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function Page() {
  usePermissionSync();
  return (
    <>
      <Can permission="products.view">
        <span>Products link</span>
      </Can>
      <Can permission="products.create">
        <button type="button">Create product</button>
      </Can>
    </>
  );
}

describe("permission refresh", () => {
  it("updates <Can> and refetches admin data when the admin's permissions change", async () => {
    const { client } = renderWithPermissions(<Page />, { fullAccess: false, codes: new Set(["PRODUCTS_VIEW"]) });
    const invalidate = vi.spyOn(client, "invalidateQueries");

    expect(screen.getByText("Products link")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create product" })).toBeNull();

    act(() => seedMyPermissions(client, ["PRODUCTS_CREATE"], "v2"));

    await waitFor(() => expect(screen.getByRole("button", { name: "Create product" })).toBeTruthy());
    expect(screen.queryByText("Products link")).toBeNull();
    expect(invalidate).toHaveBeenCalledTimes(1);
    const { predicate } = invalidate.mock.calls[0]![0] as { predicate: (query: { queryKey: readonly unknown[] }) => boolean };
    expect(predicate({ queryKey: adminKeys.products.all })).toBe(true);
    expect(predicate({ queryKey: adminKeys.me.permissions(TEST_USER_ID) })).toBe(false);
    expect(toast.info).toHaveBeenCalled();
  });

  it("does not announce a change on the first load", () => {
    const { client } = renderWithPermissions(<Page />, { fullAccess: false, codes: new Set(["PRODUCTS_VIEW"]) });
    const invalidate = vi.spyOn(client, "invalidateQueries");

    act(() => seedMyPermissions(client, ["PRODUCTS_VIEW"], "v1"));

    expect(invalidate).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("re-reads the admin's own permissions after a 403 from any admin request", async () => {
    const client = createQueryClient();
    renderWithPermissions(<Page />, { fullAccess: false, codes: new Set(["PRODUCTS_VIEW"]) }, { client });
    const invalidate = vi.spyOn(client, "invalidateQueries");

    await client
      .fetchQuery({ queryKey: adminKeys.products.list({}), queryFn: () => Promise.reject(new ApiError("Forbidden", 403)) })
      .catch(() => undefined);

    expect(invalidate).toHaveBeenCalledWith({ queryKey: adminKeys.me.all });
  });

  it("does not loop when the permissions request itself is forbidden", async () => {
    vi.mocked(getMyPermissions).mockRejectedValueOnce(new ApiError("Forbidden", 403));
    const client = createQueryClient();
    renderWithPermissions(<Page />, null, { client });
    const invalidate = vi.spyOn(client, "invalidateQueries");

    await waitFor(() => expect(client.getQueryState(adminKeys.me.permissions(TEST_USER_ID))?.status).toBe("error"));

    expect(invalidate).not.toHaveBeenCalled();
    expect(screen.queryByText("Products link")).toBeNull();
  });
});

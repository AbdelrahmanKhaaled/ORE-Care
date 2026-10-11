import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { Can } from "./can";
import { renderWithPermissions } from "@/test/render-with-permissions";

vi.mock("@/services/api/permissions.api", () => ({
  getMyPermissions: vi.fn(() => new Promise(() => undefined)),
}));

afterEach(cleanup);

function Actions() {
  return (
    <>
      <Can permission="products.create">
        <button type="button">Create product</button>
      </Can>
      <Can permission="products.delete" fallback={<span>No delete</span>}>
        <button type="button">Delete product</button>
      </Can>
      <Can permission="orders.update">
        <button type="button">Update order</button>
      </Can>
      <Can permission="users.manage_admins">
        <button type="button">Manage permissions</button>
      </Can>
    </>
  );
}

describe("<Can> with real permissions", () => {
  it("shows every action to SUPER_ADMIN", () => {
    renderWithPermissions(<Actions />, { fullAccess: true, codes: new Set() });

    for (const name of ["Create product", "Delete product", "Update order", "Manage permissions"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
  });

  it("shows an ADMIN only the actions they are assigned", () => {
    renderWithPermissions(<Actions />, { fullAccess: false, codes: new Set(["PRODUCTS_CREATE", "ORDERS_UPDATE_STATUS"]) });

    expect(screen.getByRole("button", { name: "Create product" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Update order" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete product" })).toBeNull();
    expect(screen.getByText("No delete")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Manage permissions" })).toBeNull();
  });

  it("shows no protected action while permissions are still loading", () => {
    renderWithPermissions(<Actions />, null);

    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText("No delete")).toBeTruthy();
  });
});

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
      <Can permission="erp.sync">
        <button type="button">Run ERP sync</button>
      </Can>
      <Can permission="products.update" fallback={<span>No edit</span>}>
        <button type="button">Edit product</button>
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

    for (const name of ["Run ERP sync", "Edit product", "Update order", "Manage permissions"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
  });

  it("shows an ADMIN only the actions they are assigned", () => {
    renderWithPermissions(<Actions />, { fullAccess: false, codes: new Set(["ERP_SYNC", "ORDERS_UPDATE_STATUS"]) });

    expect(screen.getByRole("button", { name: "Run ERP sync" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Update order" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit product" })).toBeNull();
    expect(screen.getByText("No edit")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Manage permissions" })).toBeNull();
  });

  it("shows no protected action while permissions are still loading", () => {
    renderWithPermissions(<Actions />, null);

    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText("No edit")).toBeTruthy();
  });
});

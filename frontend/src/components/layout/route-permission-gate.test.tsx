import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { renderWithPermissions } from "@/test/render-with-permissions";
import { RoutePermissionGate } from "./route-permission-gate";

const navigation = vi.hoisted(() => ({ pathname: "/" }));

vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname }));
vi.mock("@/services/api/permissions.api", () => ({
  getMyPermissions: vi.fn(() => new Promise(() => undefined)),
}));

afterEach(cleanup);

function renderAt(pathname: string, permissions: Parameters<typeof renderWithPermissions>[1]) {
  navigation.pathname = pathname;
  return renderWithPermissions(
    <RoutePermissionGate>
      <p>Protected page</p>
    </RoutePermissionGate>,
    permissions
  );
}

describe("<RoutePermissionGate>", () => {
  it("lets SUPER_ADMIN open any page", () => {
    for (const path of ["/", "/products/create", "/users/abc", "/analytics"]) {
      renderAt(path, { fullAccess: true, codes: new Set() });
      expect(screen.getByText("Protected page")).toBeTruthy();
      cleanup();
    }
  });

  it("lets an ADMIN open a page they have the permission for", () => {
    renderAt("/products", { fullAccess: false, codes: new Set(["PRODUCTS_VIEW"]) });
    expect(screen.getByText("Protected page")).toBeTruthy();
  });

  it("shows access denied when an ADMIN opens a page by URL without the permission", () => {
    renderAt("/products/create", { fullAccess: false, codes: new Set(["PRODUCTS_VIEW"]) });

    expect(screen.queryByText("Protected page")).toBeNull();
    expect(screen.getByText("You don't have access to this page")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to Products" }).getAttribute("href")).toBe("/products");
  });

  it("explains when an ADMIN has no dashboard permission at all", () => {
    renderAt("/", { fullAccess: false, codes: new Set() });

    expect(screen.queryByText("Protected page")).toBeNull();
    expect(screen.getByText(/no dashboard permissions yet/)).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("renders nothing protected while permissions load", () => {
    renderAt("/orders", null);

    expect(screen.queryByText("Protected page")).toBeNull();
    expect(screen.getByText("Checking your access")).toBeTruthy();
  });
});

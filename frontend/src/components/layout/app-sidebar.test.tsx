import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";
import { SidebarProvider } from "@/components/ui/sidebar";
import { renderWithPermissions } from "@/test/render-with-permissions";
import { AppSidebar } from "./app-sidebar";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/features/auth/hooks/use-logout", () => ({ useLogout: () => ({ logout: vi.fn(), pending: false }) }));
vi.mock("@/services/api/permissions.api", () => ({
  getMyPermissions: vi.fn(() => new Promise(() => undefined)),
}));

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

afterEach(cleanup);

const ALL_MODULES = [
  "Dashboard",
  "Analytics",
  "Products",
  "Categories",
  "Brands",
  "Inventory",
  "Branches",
  "ERP Sync",
  "Orders",
  "Users",
  "Reviews",
  "Loyalty Points",
  "Coupons",
  "Audit Logs",
];

function navLinks() {
  const nav = screen.getByLabelText("Main navigation");
  return within(nav)
    .queryAllByRole("link")
    .map((link) => link.textContent?.trim())
    .filter((text): text is string => Boolean(text) && ALL_MODULES.includes(text!));
}

function renderSidebar(permissions: Parameters<typeof renderWithPermissions>[1]) {
  return renderWithPermissions(
    <SidebarProvider>
      <AppSidebar />
    </SidebarProvider>,
    permissions
  );
}

describe("<AppSidebar> navigation filtering", () => {
  it("shows every module to SUPER_ADMIN", () => {
    renderSidebar({ fullAccess: true, codes: new Set() });
    expect(navLinks()).toEqual(ALL_MODULES);
  });

  it("shows an ADMIN only the modules they can view", () => {
    renderSidebar({ fullAccess: false, codes: new Set(["PRODUCTS_VIEW", "ORDERS_VIEW", "REVIEWS_VIEW", "PRODUCTS_CREATE"]) });

    expect(navLinks()).toEqual(["Products", "Branches", "Orders", "Reviews"]);
    expect(screen.queryByText("Overview")).toBeNull();
  });

  it("shows Audit Logs only with AUDIT_VIEW", () => {
    renderSidebar({ fullAccess: false, codes: new Set(["AUDIT_VIEW"]) });
    expect(navLinks()).toEqual(["Audit Logs"]);
  });

  it("shows Loyalty Points only with LOYALTY_VIEW", () => {
    renderSidebar({ fullAccess: false, codes: new Set(["LOYALTY_VIEW"]) });
    expect(navLinks()).toEqual(["Loyalty Points"]);
  });

  it("shows Coupons only with COUPONS_VIEW", () => {
    renderSidebar({ fullAccess: false, codes: new Set(["COUPONS_CREATE", "COUPONS_UPDATE"]) });
    expect(navLinks()).toEqual([]);
    cleanup();
    renderSidebar({ fullAccess: false, codes: new Set(["COUPONS_VIEW"]) });
    expect(navLinks()).toEqual(["Coupons"]);
  });

  it("shows ERP Sync only with ERP_VIEW and Branches with orders or inventory access", () => {
    renderSidebar({ fullAccess: false, codes: new Set(["ERP_SYNC"]) });
    expect(navLinks()).toEqual([]);
    cleanup();
    renderSidebar({ fullAccess: false, codes: new Set(["ERP_VIEW", "INVENTORY_VIEW"]) });
    expect(navLinks()).toEqual(["Inventory", "Branches", "ERP Sync"]);
  });

  it("shows no module to an ADMIN without permissions", () => {
    renderSidebar({ fullAccess: false, codes: new Set() });
    expect(navLinks()).toEqual([]);
  });

  it("shows skeletons, not modules, while permissions load", () => {
    renderSidebar(null);

    expect(navLinks()).toEqual([]);
    expect(screen.getByLabelText("Loading navigation")).toBeTruthy();
  });
});

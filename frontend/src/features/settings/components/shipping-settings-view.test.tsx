import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithPermissions } from "@/test/render-with-permissions";
import { ApiError } from "@/types/api-error";
import type { ShippingSettings } from "@/types/admin";
import { getShippingSettings, updateShippingSettings } from "@/services/api/settings.api";
import { SHIPPING_RULE_EXPLANATION, ShippingSettingsView } from "./shipping-settings-view";

vi.mock("next/navigation", () => ({ usePathname: () => "/settings/shipping", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/services/api/permissions.api", () => ({ getMyPermissions: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/settings.api", () => ({ getShippingSettings: vi.fn(), updateShippingSettings: vi.fn() }));

const settings = (overrides: Partial<ShippingSettings> = {}): ShippingSettings => ({
  shippingFee: 20,
  freeShippingThreshold: 150,
  currency: "SAR",
  scope: "ALL_REGIONS",
  isConfigured: true,
  updatedAt: "2026-12-16T10:00:00.000Z",
  updatedBy: { id: "u1", fullName: "Store Owner" },
  ...overrides,
});

const feeInput = () => screen.getByLabelText(/Shipping fee \(SAR\)/) as HTMLInputElement;
const thresholdInput = () => screen.getByLabelText(/Free shipping threshold \(SAR\)/) as HTMLInputElement;

beforeEach(() => {
  vi.mocked(getShippingSettings).mockResolvedValue(settings());
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ShippingSettingsView", () => {
  it("shows the current values and explains the rule", async () => {
    renderWithPermissions(<ShippingSettingsView />, { fullAccess: true, codes: new Set() });

    expect(await screen.findByText(SHIPPING_RULE_EXPLANATION)).toBeTruthy();
    expect(feeInput().value).toBe("20.00");
    expect(thresholdInput().value).toBe("150.00");
    expect(screen.getAllByText("20 SAR").length).toBeGreaterThan(0);
    expect(screen.getByText("149.99 SAR")).toBeTruthy(); // example: just below the threshold pays the fee
    expect(screen.getAllByText("150 SAR").length).toBeGreaterThan(0);
    expect(screen.getByText(/by Store Owner/)).toBeTruthy();
  });

  it("saves both values as numbers", async () => {
    vi.mocked(updateShippingSettings).mockResolvedValue(settings({ shippingFee: 25, freeShippingThreshold: 200 }));
    renderWithPermissions(<ShippingSettingsView />, { fullAccess: true, codes: new Set() });
    await screen.findByText(SHIPPING_RULE_EXPLANATION);

    fireEvent.change(feeInput(), { target: { value: "25" } });
    fireEvent.change(thresholdInput(), { target: { value: "200" } });
    fireEvent.click(screen.getByRole("button", { name: "Save shipping settings" }));

    await waitFor(() => expect(updateShippingSettings).toHaveBeenCalledWith({ shippingFee: 25, freeShippingThreshold: 200 }));
    await waitFor(() => expect(feeInput().value).toBe("25.00"));
  });

  it("refuses negative values and more than two decimals before calling the API", async () => {
    renderWithPermissions(<ShippingSettingsView />, { fullAccess: true, codes: new Set() });
    await screen.findByText(SHIPPING_RULE_EXPLANATION);

    fireEvent.change(feeInput(), { target: { value: "-1" } });
    fireEvent.change(thresholdInput(), { target: { value: "150.555" } });
    fireEvent.click(screen.getByRole("button", { name: "Save shipping settings" }));

    expect(await screen.findByText(/Shipping fee must be 0 or more/)).toBeTruthy();
    expect(screen.getByText(/Free shipping threshold must be 0 or more/)).toBeTruthy();
    expect(updateShippingSettings).not.toHaveBeenCalled();
  });

  it("shows backend validation errors on the field", async () => {
    vi.mocked(updateShippingSettings).mockRejectedValue(
      new ApiError("Request validation failed", 422, "VALIDATION_ERROR", [{ path: "shippingFee", message: "Shipping fee is too large" }]),
    );
    renderWithPermissions(<ShippingSettingsView />, { fullAccess: true, codes: new Set() });
    await screen.findByText(SHIPPING_RULE_EXPLANATION);

    fireEvent.change(feeInput(), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Save shipping settings" }));
    expect(await screen.findByText("Shipping fee is too large")).toBeTruthy();
  });

  it("is read-only for an admin who may only view settings", async () => {
    renderWithPermissions(<ShippingSettingsView />, { fullAccess: false, codes: new Set(["SETTINGS_VIEW"]) });
    await screen.findByText(SHIPPING_RULE_EXPLANATION);

    expect(feeInput().disabled).toBe(true);
    expect(thresholdInput().disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save shipping settings" })).toBeNull();
  });
});

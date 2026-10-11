import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithPermissions } from "@/test/render-with-permissions";
import { ApiError } from "@/types/api-error";
import type { CouponDetail, CouponItem, CouponRedemptionItem } from "@/types/admin";
import {
  createCoupon,
  getCoupon,
  getCouponRedemptions,
  getCoupons,
  setCouponActive,
  updateCoupon,
} from "@/services/api/coupons.api";
import { CouponDetailView } from "./coupon-detail-view";
import { CouponCreateView, CouponEditView } from "./coupon-editor-views";
import { CouponsView } from "./coupons-view";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/coupons", useRouter: () => router }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn() } }));
vi.mock("@/services/api/permissions.api", () => ({ getMyPermissions: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/coupons.api", () => ({
  getCoupons: vi.fn(),
  getCoupon: vi.fn(),
  createCoupon: vi.fn(),
  updateCoupon: vi.fn(),
  setCouponActive: vi.fn(),
  getCouponRedemptions: vi.fn(),
}));

const COUPON_ID = "0190a000-0000-7000-8000-0000000000a1";
const VIEW = new Set(["COUPONS_VIEW"]);
const ALL = new Set(["COUPONS_VIEW", "COUPONS_CREATE", "COUPONS_UPDATE", "ORDERS_VIEW", "USERS_VIEW"]);

function coupon(overrides: Partial<CouponItem> = {}): CouponItem {
  return {
    id: COUPON_ID,
    code: "SUMMER15",
    description: "Summer campaign",
    discountType: "PERCENTAGE",
    discountValue: 15,
    maxDiscountAmount: 50,
    minOrderAmount: 200,
    usageLimitTotal: 100,
    usageLimitPerUser: 1,
    timesUsed: 3,
    startsAt: null,
    endsAt: null,
    isActive: true,
    status: "ACTIVE",
    createdAt: "2026-10-01T08:00:00.000Z",
    updatedAt: "2026-10-01T08:00:00.000Z",
    ...overrides,
  };
}

function detail(overrides: Partial<CouponDetail> = {}): CouponDetail {
  return {
    ...coupon(),
    usage: { redemptions: 3, cancelledRedemptions: 1, uniqueCustomers: 3, totalDiscount: 120.5, remainingUses: 97 },
    ...overrides,
  };
}

const redemption: CouponRedemptionItem = {
  id: "r1",
  couponId: COUPON_ID,
  couponCode: "SUMMER15",
  discountAmount: 45,
  createdAt: "2026-10-02T10:00:00.000Z",
  customer: { id: "0190a000-0000-7000-8000-0000000000c1", fullName: "Sara Customer", phone: "+966500000001" },
  order: { id: "0190a000-0000-7000-8000-0000000000d1", orderNumber: "ORE-1001", status: "PENDING", totalAmount: 255 },
};

const page = <T,>(items: T[]) => ({ items, pagination: { page: 1, limit: 20, total: items.length, totalPages: 1 } });

beforeEach(() => {
  vi.mocked(getCoupons).mockResolvedValue(page([coupon(), coupon({ id: "c2", code: "OLD10", isActive: false, status: "INACTIVE" })]));
  vi.mocked(getCoupon).mockResolvedValue(detail());
  vi.mocked(getCouponRedemptions).mockResolvedValue(page([redemption]));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("<CouponsView>", () => {
  it("denies an ADMIN without coupons.view and never calls the API", () => {
    renderWithPermissions(<CouponsView />, { fullAccess: false, codes: new Set(["ORDERS_VIEW"]) });
    expect(screen.getByText("You don't have access to this coupon page")).toBeTruthy();
    expect(getCoupons).not.toHaveBeenCalled();
  });

  it("lists coupons with their discount, usage and status", async () => {
    renderWithPermissions(<CouponsView />, { fullAccess: false, codes: VIEW });
    const table = within(await screen.findByRole("table"));
    await table.findByText("SUMMER15");
    expect(getCoupons).toHaveBeenCalledWith({ page: 1, limit: 20 });
    expect(table.getAllByText("15% off (max 50 SAR)")).toHaveLength(2);
    expect(table.getAllByText("3 / 100")).toHaveLength(2);
    expect(table.getByText("Active")).toBeTruthy();
    expect(table.getByText("Disabled")).toBeTruthy();
  });

  it("hides create, edit and toggle without the matching permissions", async () => {
    renderWithPermissions(<CouponsView />, { fullAccess: false, codes: VIEW });
    await screen.findByText("SUMMER15");
    expect(screen.queryByRole("link", { name: /Add coupon/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Edit SUMMER15" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Disable SUMMER15" })).toBeNull();
  });

  it("filters by type and status and searches by code", async () => {
    renderWithPermissions(<CouponsView />, { fullAccess: false, codes: VIEW });
    await screen.findByText("SUMMER15");

    fireEvent.change(screen.getByLabelText("Filter by type"), { target: { value: "FIXED_AMOUNT" } });
    await waitFor(() => expect(getCoupons).toHaveBeenLastCalledWith({ page: 1, limit: 20, type: "FIXED_AMOUNT" }));
    fireEvent.change(screen.getByLabelText("Filter by status"), { target: { value: "EXPIRED" } });
    await waitFor(() =>
      expect(getCoupons).toHaveBeenLastCalledWith({ page: 1, limit: 20, type: "FIXED_AMOUNT", status: "EXPIRED" })
    );
    fireEvent.change(screen.getByLabelText("Search coupons by code"), { target: { value: "summ" } });
    await waitFor(() =>
      expect(getCoupons).toHaveBeenLastCalledWith({ page: 1, limit: 20, type: "FIXED_AMOUNT", status: "EXPIRED", search: "summ" })
    );
  });

  it("shows an empty state that offers to clear filters", async () => {
    vi.mocked(getCoupons).mockResolvedValue(page([]));
    renderWithPermissions(<CouponsView />, { fullAccess: false, codes: VIEW });
    expect(await screen.findByText("No coupons yet")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Filter by status"), { target: { value: "ACTIVE" } });
    expect(await screen.findByText("No matching coupons")).toBeTruthy();
  });

  it("enables and disables a coupon from the list", async () => {
    vi.mocked(setCouponActive).mockResolvedValue(detail({ isActive: false, status: "INACTIVE" }));
    renderWithPermissions(<CouponsView />, { fullAccess: false, codes: ALL });
    fireEvent.click(await screen.findByRole("button", { name: "Disable SUMMER15" }));
    await waitFor(() => expect(setCouponActive).toHaveBeenCalledWith(COUPON_ID, false));
    fireEvent.click(screen.getByRole("button", { name: "Enable OLD10" }));
    await waitFor(() => expect(setCouponActive).toHaveBeenCalledWith("c2", true));
  });

  it("shows the redemption history with customer and order links", async () => {
    renderWithPermissions(<CouponsView />, { fullAccess: false, codes: ALL });
    await screen.findByText("SUMMER15");
    fireEvent.click(screen.getByRole("button", { name: "Redemption history" }));

    const table = within(await screen.findByRole("table"));
    await table.findByText("Sara Customer");
    expect(getCouponRedemptions).toHaveBeenCalledWith({ page: 1, limit: 20 });
    expect(table.getByRole("link", { name: "ORE-1001" }).getAttribute("href")).toBe(`/orders/${redemption.order.id}`);
    expect(table.getByText("− 45 SAR")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Search redemptions"), { target: { value: "ORE-1001" } });
    await waitFor(() => expect(getCouponRedemptions).toHaveBeenLastCalledWith({ page: 1, limit: 20, search: "ORE-1001" }));
  });

  it("does not query an invalid redemption date range", async () => {
    renderWithPermissions(<CouponsView />, { fullAccess: false, codes: VIEW });
    await screen.findByText("SUMMER15");
    fireEvent.click(screen.getByRole("button", { name: "Redemption history" }));
    await screen.findByText("Sara Customer");

    const [from, to] = screen.getAllByDisplayValue("").filter((input) => (input as HTMLInputElement).type === "date");
    fireEvent.change(to!, { target: { value: "2026-10-01" } });
    fireEvent.change(from!, { target: { value: "2026-10-05" } });
    expect(await screen.findByText(/The start date must be on or before the end date/)).toBeTruthy();
    expect(getCouponRedemptions).not.toHaveBeenCalledWith(expect.objectContaining({ from: "2026-10-05T00:00:00.000Z" }));
  });
});

describe("<CouponDetailView>", () => {
  it("shows usage, settings and the coupon's redemptions", async () => {
    renderWithPermissions(<CouponDetailView id={COUPON_ID} />, { fullAccess: false, codes: VIEW });
    expect(await screen.findByRole("heading", { name: "SUMMER15" })).toBeTruthy();
    expect(screen.getByTestId("coupon-uses").textContent).toContain("97 of 100 left");
    expect(screen.getByText("120.5 SAR")).toBeTruthy();
    expect(screen.getByText("Summer campaign")).toBeTruthy();
    await waitFor(() => expect(getCouponRedemptions).toHaveBeenCalledWith({ page: 1, limit: 20, couponId: COUPON_ID }));
    expect(screen.queryByRole("button", { name: "Disable" })).toBeNull();
  });

  it("asks before disabling and then disables", async () => {
    vi.mocked(setCouponActive).mockResolvedValue(detail({ isActive: false, status: "INACTIVE" }));
    renderWithPermissions(<CouponDetailView id={COUPON_ID} />, { fullAccess: false, codes: ALL });
    fireEvent.click(await screen.findByRole("button", { name: "Disable" }));
    const dialog = await screen.findByRole("alertdialog").catch(() => screen.findByRole("dialog"));
    expect(within(dialog).getByText(/Orders already placed keep their discount/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Disable" }));
    await waitFor(() => expect(setCouponActive).toHaveBeenCalledWith(COUPON_ID, false));
  });

  it("shows not found for a malformed id without calling the API", () => {
    renderWithPermissions(<CouponDetailView id="nope" />, { fullAccess: false, codes: VIEW });
    expect(screen.getByText("This link doesn't point to a coupon")).toBeTruthy();
    expect(getCoupon).not.toHaveBeenCalled();
  });
});

describe("<CouponForm>", () => {
  const field = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement;

  it("is denied without coupons.create", () => {
    renderWithPermissions(<CouponCreateView />, { fullAccess: false, codes: VIEW });
    expect(screen.getByText("You don't have access to this coupon page")).toBeTruthy();
  });

  it("validates the rules before sending", async () => {
    renderWithPermissions(<CouponCreateView />, { fullAccess: false, codes: ALL });
    fireEvent.change(field(/^Code/), { target: { value: "x!" } });
    fireEvent.change(field(/^Percentage/), { target: { value: "150" } });
    fireEvent.change(field(/^Usage limit/), { target: { value: "5" } });
    fireEvent.change(field(/^Per-customer limit/), { target: { value: "10" } });
    fireEvent.change(field(/^Starts/), { target: { value: "2026-12-10T10:00" } });
    fireEvent.change(field(/^Ends/), { target: { value: "2026-12-01T10:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Create coupon" }));

    expect(await screen.findByText("Use 3-40 letters, numbers, dashes or underscores")).toBeTruthy();
    expect(screen.getByText("Percentage must be greater than 0 and at most 100")).toBeTruthy();
    expect(screen.getByText("Per-customer limit cannot exceed the usage limit")).toBeTruthy();
    expect(screen.getByText("End date must be after the start date")).toBeTruthy();
    expect(createCoupon).not.toHaveBeenCalled();
  });

  it("creates a percentage coupon with an uppercased code and opens it", async () => {
    vi.mocked(createCoupon).mockResolvedValue(detail());
    renderWithPermissions(<CouponCreateView />, { fullAccess: false, codes: ALL });
    fireEvent.change(field(/^Code/), { target: { value: "summer15" } });
    fireEvent.change(field(/^Percentage/), { target: { value: "15" } });
    fireEvent.change(field(/^Maximum discount/), { target: { value: "50" } });
    fireEvent.change(field(/^Minimum order/), { target: { value: "200" } });
    fireEvent.change(field(/^Per-customer limit/), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Create coupon" }));

    await waitFor(() =>
      expect(createCoupon).toHaveBeenCalledWith({
        code: "SUMMER15",
        description: null,
        discountType: "PERCENTAGE",
        discountValue: 15,
        maxDiscountAmount: 50,
        minOrderAmount: 200,
        usageLimitTotal: null,
        usageLimitPerUser: 1,
        startsAt: null,
        endsAt: null,
        isActive: true,
      })
    );
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/coupons/${COUPON_ID}`));
  });

  it("sends free delivery with no value and no cap", async () => {
    vi.mocked(createCoupon).mockResolvedValue(detail({ discountType: "FREE_DELIVERY", discountValue: 0 }));
    renderWithPermissions(<CouponCreateView />, { fullAccess: false, codes: ALL });
    fireEvent.change(field(/^Code/), { target: { value: "SHIPFREE" } });
    fireEvent.change(field(/^Type/), { target: { value: "FREE_DELIVERY" } });
    expect(screen.queryByLabelText(/^Percentage/)).toBeNull();
    expect(screen.getByText(/Delivery is currently free, so this has no effect on totals yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create coupon" }));
    await waitFor(() =>
      expect(createCoupon).toHaveBeenCalledWith(
        expect.objectContaining({ code: "SHIPFREE", discountType: "FREE_DELIVERY", discountValue: 0, maxDiscountAmount: null })
      )
    );
  });

  it("shows a duplicate code from the backend on the code field", async () => {
    vi.mocked(createCoupon).mockRejectedValue(new ApiError("A coupon with this code already exists", 409, "CONFLICT"));
    renderWithPermissions(<CouponCreateView />, { fullAccess: false, codes: ALL });
    fireEvent.change(field(/^Code/), { target: { value: "SUMMER15" } });
    fireEvent.change(field(/^Percentage/), { target: { value: "15" } });
    fireEvent.click(screen.getByRole("button", { name: "Create coupon" }));
    expect(await screen.findByText("A coupon with this code already exists")).toBeTruthy();
    expect(field(/^Code/).getAttribute("aria-invalid")).toBe("true");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("shows backend validation errors on their fields", async () => {
    vi.mocked(createCoupon).mockRejectedValue(
      new ApiError("Validation failed", 422, "VALIDATION_ERROR", [{ path: "minOrderAmount", message: "Minimum order is too large" }])
    );
    renderWithPermissions(<CouponCreateView />, { fullAccess: false, codes: ALL });
    fireEvent.change(field(/^Code/), { target: { value: "BIGORDER" } });
    fireEvent.change(field(/^Percentage/), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Create coupon" }));
    expect(await screen.findByText("Minimum order is too large")).toBeTruthy();
  });

  it("edits a used coupon without resending its locked code", async () => {
    vi.mocked(updateCoupon).mockResolvedValue(detail({ discountValue: 20 }));
    renderWithPermissions(<CouponEditView id={COUPON_ID} />, { fullAccess: false, codes: ALL });
    await screen.findByDisplayValue("SUMMER15");
    expect(field(/^Code/).readOnly).toBe(true);
    expect(screen.getByText("Locked: this coupon has already been used.")).toBeTruthy();

    fireEvent.change(field(/^Percentage/), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(updateCoupon).toHaveBeenCalled());
    const [id, payload] = vi.mocked(updateCoupon).mock.calls[0]!;
    expect(id).toBe(COUPON_ID);
    expect(payload).not.toHaveProperty("code");
    expect(payload).toMatchObject({ discountValue: 20, maxDiscountAmount: 50, usageLimitTotal: 100 });
  });

  it("is denied without coupons.update", async () => {
    renderWithPermissions(<CouponEditView id={COUPON_ID} />, { fullAccess: false, codes: VIEW });
    expect(screen.getByText("You don't have access to this coupon page")).toBeTruthy();
    expect(getCoupon).not.toHaveBeenCalled();
  });
});

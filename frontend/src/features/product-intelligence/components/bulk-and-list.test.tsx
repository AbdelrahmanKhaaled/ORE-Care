import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithPermissions } from "@/test/render-with-permissions";
import { ProductsView } from "@/features/products/components/products-view";
import * as api from "@/services/api/product-intelligence.api";
import { getProducts } from "@/services/api/products.api";
import type { ProductSummary } from "@/types/admin";
import type { BulkPreview } from "@/types/product-intelligence";
import { setIntelligenceLanguage } from "../language";
import { EDITOR, OTHER_ID, PRODUCT_ID, VIEWER, options, page, summary, uid } from "../test-fixtures";
import { MAX_BULK_PRODUCTS } from "./bulk-edit-dialog";
import { toggleSelection } from "./product-list";

vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/services/api/permissions.api", () => ({ getMyPermissions: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/erp.api", () => ({ getErpStatus: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/catalog.api", () => ({ getCategories: vi.fn(async () => ({ items: [] })), getBrands: vi.fn(async () => ({ items: [] })) }));
vi.mock("@/services/api/product-intelligence.api");
vi.mock("@/services/api/products.api");

const mocked = vi.mocked(api);
const product = (id: string, name: string) =>
  ({
    id, name, nameAr: null, nameEn: name, erpExternalId: `E-${name}`, sku: null, barcode: null, status: "ACTIVE", isFeatured: false, brand: null, primaryImage: null,
    categories: [], price: 1, regularPrice: 1, salePrice: null, compareAtPrice: null, onSale: false, currency: "SAR", slug: name, ratingAvg: 0, ratingCount: 0,
    availability: { erpAvailable: 1, reservedQuantity: 0, sellable: 1, lowStockThreshold: 0, stockStatus: "IN_STOCK" }, erpUpdatedAt: null, erpSyncedAt: null,
    publishedAt: null, createdAt: "", updatedAt: "", deletedAt: null,
  }) as unknown as ProductSummary;

const change = (productId: string, name: string, over: object = {}) => ({
  productId, name, expectedVersion: 4, changes: [{ field: "careClass" as const, before: "UNCLASSIFIED", after: "FACE_SKINCARE" }], problems: [], withdrawsApproval: false, missingFields: [], ...over,
});
const preview: BulkPreview = {
  items: [
    change(PRODUCT_ID, "Alpha", { withdrawsApproval: true }),
    change(OTHER_ID, "Beta", { problems: [{ path: "allergenDeclaration", message: "The ingredient list contains a known allergen" }] }),
  ],
  summary: { selected: 2, willChange: 1, unchanged: 0, withProblems: 1, approvalsWithdrawn: 1 },
};

beforeEach(() => {
  vi.mocked(getProducts).mockResolvedValue(page([product(PRODUCT_ID, "Alpha"), product(OTHER_ID, "Beta")]));
  mocked.getIntelligenceSummaries.mockResolvedValue([summary(PRODUCT_ID)]);
  mocked.getIntelligenceOptions.mockResolvedValue(options);
  mocked.previewBulkChange.mockResolvedValue(preview);
  mocked.applyBulkChange.mockResolvedValue({
    results: [{ productId: PRODUCT_ID, status: "FAILED", changedFields: [], error: { code: "CONFLICT", message: "This product was changed by someone else. Reload it and try again." } }],
    summary: { selected: 1, updated: 0, unchanged: 0, failed: 1 },
  });
});
afterEach(() => {
  act(() => setIntelligenceLanguage("en"));
  cleanup();
  vi.clearAllMocks();
});

async function openBulk() {
  renderWithPermissions(<ProductsView />, EDITOR);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Select Alpha" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Beta" }));
  fireEvent.click(screen.getByRole("button", { name: "Bulk edit intelligence" }));
  const dialog = screen.getByRole("dialog", { name: "Bulk edit product intelligence" });
  await within(dialog).findByLabelText(/Add a field/);
  return dialog;
}

describe("product list", () => {
  it("shows review, completeness and both eligibilities per product, and says so when they are unavailable", async () => {
    renderWithPermissions(<ProductsView />, VIEWER);
    const row = (await screen.findByText("Alpha")).closest("tr")!;
    await waitFor(() => expect(row.textContent).toContain("Pending review"));
    expect(row.textContent).toContain("72% complete");
    expect(row.textContent).toContain("Routine: Not eligible");
    expect(row.textContent).toContain("Recommendations: Eligible");
    expect(screen.getByText("Beta").closest("tr")!.textContent).toContain("Status unavailable");
  });

  it("sends the intelligence filters to the API and can clear them", async () => {
    renderWithPermissions(<ProductsView />, VIEWER);
    await screen.findByText("Alpha");
    const filters = screen.getByRole("group", { name: "Product intelligence filters" });
    fireEvent.change(within(filters).getByLabelText("Review"), { target: { value: "PENDING_REVIEW" } });
    fireEvent.change(within(filters).getByLabelText("Missing"), { target: { value: "ALLERGENS" } });
    await waitFor(() => expect(getProducts).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, reviewStatus: "PENDING_REVIEW", missingField: "ALLERGENS" })));
    fireEvent.click(within(filters).getByRole("button", { name: "Clear" }));
    expect((within(filters).getByLabelText("Review") as HTMLSelectElement).value).toBe("");
  });

  it("offers selection and bulk editing only to admins who may edit", async () => {
    renderWithPermissions(<ProductsView />, VIEWER);
    await screen.findByText("Alpha");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("never selects more products than one bulk change can hold", () => {
    const many = Array.from({ length: MAX_BULK_PRODUCTS + 20 }, (_, i) => ({ id: uid(1000 + i), name: `P${i}` }));
    const full = toggleSelection(new Map(), many, true);
    expect(full.size).toBe(MAX_BULK_PRODUCTS);
    expect(toggleSelection(full, many.slice(0, 5), false).size).toBe(MAX_BULK_PRODUCTS - 5);
  });
});

describe("bulk edit", () => {
  it("previews first, leaves out products with problems and applies only after confirmation", async () => {
    const dialog = await openBulk();
    const previewButton = within(dialog).getByRole("button", { name: "Preview" }) as HTMLButtonElement;
    expect(previewButton.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Add a field/), { target: { value: "careClass" } });
    fireEvent.change(within(dialog).getByLabelText("Value"), { target: { value: "FACE_SKINCARE" } });
    fireEvent.click(previewButton);

    const source = { type: "OPERATIONS", operations: [{ op: "SET", field: "careClass", value: "FACE_SKINCARE" }] };
    await waitFor(() => expect(api.previewBulkChange).toHaveBeenCalledWith([PRODUCT_ID, OTHER_ID], source));
    expect(await within(dialog).findByText("Withdraws approval")).toBeTruthy();
    expect(within(dialog).getByText(/contains a known allergen/)).toBeTruthy();
    expect(within(dialog).getAllByText("Face skincare").length).toBeGreaterThan(0);

    const apply = within(dialog).getByRole("button", { name: "Apply to 1 product(s)" }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    expect(api.applyBulkChange).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /I checked the preview/ }));
    fireEvent.click(apply);
    await waitFor(() => expect(api.applyBulkChange).toHaveBeenCalledWith([{ productId: PRODUCT_ID, expectedVersion: 4 }], source, false));
    // A failure is reported per product, not hidden behind a general success message.
    expect(await within(dialog).findByText("0 updated, 0 unchanged, 1 failed")).toBeTruthy();
    expect(within(dialog).getByText(/changed by someone else/)).toBeTruthy();
  });

  it("asks separately before replacing existing values with a template", async () => {
    const dialog = await openBulk();
    fireEvent.click(within(dialog).getByRole("radio", { name: "Apply a template" }));
    await within(dialog).findByRole("option", { name: "Test cleanser template" });
    fireEvent.change(within(dialog).getByLabelText("Template"), { target: { value: uid(61) } });
    fireEvent.click(within(dialog).getByRole("radio", { name: "Replace existing values" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Preview" }));
    const apply = (await within(dialog).findByRole("button", { name: /Apply to/ })) as HTMLButtonElement;
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /I checked the preview/ }));
    expect(apply.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /existing values will be replaced/ }));
    fireEvent.click(apply);
    await waitFor(() =>
      expect(api.applyBulkChange).toHaveBeenCalledWith(expect.anything(), { type: "TEMPLATE", templateId: uid(61), mode: "OVERWRITE" }, true)
    );
  });

  it("works in Arabic, right to left, including messages from the API", async () => {
    act(() => setIntelligenceLanguage("ar"));
    renderWithPermissions(<ProductsView />, EDITOR);
    fireEvent.click(await screen.findByRole("checkbox", { name: "تحديد Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "تعديل جماعي لذكاء المنتج" }));
    const dialog = screen.getByRole("dialog", { name: "تعديل جماعي لذكاء المنتج" });
    expect(dialog.closest("[dir]")!.getAttribute("dir")).toBe("rtl");
    fireEvent.click(within(dialog).getByRole("radio", { name: "تطبيق قالب" }));
    await within(dialog).findByRole("option", { name: "Test cleanser template" });
    fireEvent.change(within(dialog).getByLabelText("القالب"), { target: { value: uid(61) } });
    fireEvent.click(within(dialog).getByRole("button", { name: "معاينة" }));
    expect(await within(dialog).findByText(/تحتوي قائمة المكونات على مسبب حساسية معروف/)).toBeTruthy();
  });
});

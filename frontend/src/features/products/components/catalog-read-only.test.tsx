import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithPermissions } from "@/test/render-with-permissions";
import type {
  AdminBranch,
  BrandItem,
  CategoryItem,
  InventoryItem,
  ProductDetail,
  ProductSummary,
} from "@/types/admin";
import { getProductById, getProducts, updateProductEnrichment } from "@/services/api/products.api";
import { getBranches, getBrands, getCategories } from "@/services/api/catalog.api";
import { getInventory, getProductMovements } from "@/services/api/inventory.api";
import { ProductsView } from "./products-view";
import { ProductDetailView } from "./product-detail-view";
import { CategoriesView } from "@/features/categories/components/categories-view";
import { BrandsView } from "@/features/brands/components/brands-view";
import { InventoryView } from "@/features/inventory/components/inventory-view";
import { InventoryDetailView } from "@/features/inventory/components/inventory-detail-view";
import { BranchesView } from "@/features/branches/components/branches-view";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/services/api/permissions.api", () => ({ getMyPermissions: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/erp.api", () => ({ getErpStatus: vi.fn(() => new Promise(() => undefined)), getErpRuns: vi.fn(), startErpSync: vi.fn() }));
vi.mock("@/services/api/products.api", () => ({
  getProducts: vi.fn(),
  getProductById: vi.fn(),
  updateProductEnrichment: vi.fn(),
  getSkinTypes: vi.fn(async () => [{ id: "st1", code: "OILY", name: "Oily" }]),
  getSkinConcerns: vi.fn(async () => []),
  getBeautyGoals: vi.fn(async () => []),
}));
vi.mock("@/services/api/catalog.api", () => ({
  getCategories: vi.fn(),
  getCategoryById: vi.fn(),
  getBrands: vi.fn(),
  getBrandById: vi.fn(),
  getBranches: vi.fn(),
}));
vi.mock("@/services/api/inventory.api", () => ({ getInventory: vi.fn(), getProductMovements: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const PRODUCT_ID = "0190a000-0000-7000-8000-0000000000a1";
const page = <T,>(items: T[]) => ({ items, pagination: { page: 1, limit: 10, total: items.length, totalPages: 1 } });
const ALL = { fullAccess: true, codes: new Set<string>() };
const CREATE_LIKE = /create|add product|add category|add brand|delete|adjust/i;

const summary: ProductSummary = {
  id: PRODUCT_ID,
  erpExternalId: "INB-501",
  name: "Hydra Serum",
  nameAr: "سيروم مرطب",
  nameEn: "Hydra Serum",
  slug: "hydra-serum",
  sku: "HS-30",
  barcode: "6281000000011",
  status: "ACTIVE",
  isFeatured: false,
  brand: null,
  primaryImage: null,
  categories: [{ id: "c1", name: "Serums" }],
  price: 80,
  regularPrice: 100,
  salePrice: 80,
  compareAtPrice: null,
  onSale: true,
  currency: "SAR",
  availability: { erpAvailable: 12, reservedQuantity: 3, sellable: 9, lowStockThreshold: 5, stockStatus: "IN_STOCK" },
  erpUpdatedAt: "2026-11-28T10:00:00.000Z",
  erpSyncedAt: "2026-11-29T08:00:00.000Z",
  ratingAvg: 0,
  ratingCount: 0,
  publishedAt: null,
  createdAt: "2026-11-01T08:00:00.000Z",
  updatedAt: "2026-11-29T08:00:00.000Z",
  deletedAt: null,
};

const detail: ProductDetail = {
  ...summary,
  categories: [{ id: "c1", name: "Serums", slug: "serums" }],
  shortDescription: null,
  description: "Light serum",
  descriptionAr: null,
  descriptionEn: "Light serum",
  erpPrice: 100,
  pricesIncludeVat: true,
  vatRate: 15,
  sizeValue: 30,
  sizeUnit: "ML",
  howToUse: "Apply at night",
  ingredients: null,
  keyIngredient: null,
  tags: [],
  skinTypes: [],
  skinConcerns: [],
  beautyGoals: [],
  images: [],
  branches: [
    { branchId: "b1", name: "Olaya", erpAvailable: 8 },
    { branchId: "b2", name: "Malqa", erpAvailable: 4 },
  ],
};

const inventoryItem: InventoryItem = {
  productId: PRODUCT_ID,
  name: "Hydra Serum",
  sku: "HS-30",
  barcode: "6281000000011",
  imageUrl: null,
  erpAvailable: 12,
  reservedQuantity: 3,
  sellable: 9,
  lowStockThreshold: 5,
  isLowStock: false,
  stockStatus: "IN_STOCK",
  status: "ACTIVE",
  branches: detail.branches,
  erpSyncedAt: "2026-11-29T08:00:00.000Z",
};

const category: CategoryItem = {
  id: "c2",
  erpExternalId: "CAT-7",
  erpCode: "SER",
  parentId: "c0",
  parent: { id: "c0", name: "Skincare" },
  name: "Serums",
  nameAr: "سيروم",
  nameEn: "Serums",
  slug: "serums",
  description: null,
  imageUrl: null,
  sortOrder: 0,
  isActive: true,
  productCount: 4,
  childCount: 0,
  erpUpdatedAt: "2026-11-28T10:00:00.000Z",
  createdAt: "2026-11-01T08:00:00.000Z",
  updatedAt: "2026-11-28T10:00:00.000Z",
};
const parentCategory: CategoryItem = { ...category, id: "c0", erpExternalId: "CAT-1", erpCode: "SKN", parentId: null, parent: null, name: "Skincare", nameAr: null, childCount: 1 };

const brand: BrandItem = {
  id: "br1",
  name: "Ore Lab",
  slug: "ore-lab",
  logoUrl: null,
  bannerUrl: null,
  tagline: null,
  description: null,
  sortOrder: 0,
  isActive: true,
  productCount: 7,
  createdAt: "2026-11-01T08:00:00.000Z",
  updatedAt: "2026-11-01T08:00:00.000Z",
};

const branch: AdminBranch = {
  id: "b1",
  erpExternalId: "BR-1",
  code: "RY01",
  name: "Olaya",
  nameAr: "العليا",
  nameEn: "Olaya",
  isDefault: true,
  address: "King Fahd Rd",
  district: "Olaya",
  city: "Riyadh",
  phone: "+966500000000",
  latitude: null,
  longitude: null,
  isActive: true,
  erpSyncedAt: "2026-11-29T08:00:00.000Z",
};

beforeEach(() => {
  vi.mocked(getProducts).mockResolvedValue(page([summary]));
  vi.mocked(getProductById).mockResolvedValue(detail);
  vi.mocked(updateProductEnrichment).mockResolvedValue({ ...detail, isFeatured: true });
  vi.mocked(getCategories).mockResolvedValue(page([category, parentCategory]));
  vi.mocked(getBrands).mockResolvedValue(page([brand]));
  vi.mocked(getBranches).mockResolvedValue([branch, { ...branch, id: "b2", code: null, name: "Malqa", isDefault: false, isActive: false }]);
  vi.mocked(getInventory).mockResolvedValue(page([inventoryItem]));
  vi.mocked(getProductMovements).mockResolvedValue({
    product: inventoryItem,
    ...page([
      {
        id: "m1",
        productId: PRODUCT_ID,
        type: "SALE" as const,
        quantityDelta: -3,
        quantityAfter: 9,
        orderId: "o1",
        performedBy: null,
        note: "Order ORE-1 placed",
        createdAt: "2026-11-29T09:00:00.000Z",
        performer: null,
      },
    ]),
  });
});

describe("Products (ERP owned)", () => {
  it("lists ERP data without create, edit-ERP or delete actions", async () => {
    renderWithPermissions(<ProductsView />, ALL);

    const row = (await screen.findByText("Hydra Serum")).closest("tr")!;
    expect(row.textContent).toContain("ERP INB-501");
    expect(row.textContent).toContain("HS-30");
    expect(row.textContent).toContain("6281000000011");
    expect(row.textContent).toContain("No brand");
    expect(row.textContent).toContain("80 SAR");
    expect(row.textContent).toContain("100 SAR");
    expect(row.textContent).toContain("In stock · 9");
    expect(row.textContent).toContain("ERP 12 · reserved 3");
    expect(screen.getByRole("note", { name: "Managed by INBUCO" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: CREATE_LIKE })).toBeNull();
    expect(screen.queryByRole("button", { name: CREATE_LIKE })).toBeNull();
  });

  it("shows ERP fields, branch stock and a read-only enrichment summary without PRODUCTS_UPDATE", async () => {
    renderWithPermissions(<ProductDetailView id={PRODUCT_ID} />, { fullAccess: false, codes: new Set(["PRODUCTS_VIEW"]) });

    expect(await screen.findByRole("heading", { level: 1, name: "Hydra Serum" })).toBeTruthy();
    expect(screen.getByText("INB-501")).toBeTruthy();
    const branches = screen.getByRole("table", { name: "Stock per branch" });
    expect(within(branches).getByText("Olaya")).toBeTruthy();
    expect(within(branches).getByText("8")).toBeTruthy();
    expect(screen.getByText("Apply at night")).toBeTruthy();
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("saves only the local enrichment fields", async () => {
    renderWithPermissions(<ProductDetailView id={PRODUCT_ID} />, { fullAccess: false, codes: new Set(["PRODUCTS_VIEW", "PRODUCTS_UPDATE"]) });

    const form = await screen.findByRole("form", { name: "Local product details" });
    expect(within(form).queryByLabelText(/^SKU|^Price|^Brand|^Status/)).toBeNull();
    fireEvent.click(within(form).getByRole("switch", { name: "Featured product" }));
    const tags = within(form).getByLabelText("Tags");
    fireEvent.change(tags, { target: { value: "vegan" } });
    fireEvent.keyDown(tags, { key: "Enter" });
    fireEvent.click(within(form).getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(updateProductEnrichment).toHaveBeenCalledTimes(1));
    const [id, body] = vi.mocked(updateProductEnrichment).mock.calls[0]!;
    expect(id).toBe(PRODUCT_ID);
    expect(body).toMatchObject({ isFeatured: true, tags: ["vegan"], howToUse: "Apply at night" });
    expect(Object.keys(body).sort()).toEqual(
      ["beautyGoalIds", "howToUse", "ingredients", "isFeatured", "keyIngredient", "skinConcernIds", "skinTypeIds", "tags"]
    );
  });
});

describe("Categories and brands (read-only)", () => {
  it("shows the hierarchy, ERP ids and codes without management actions", async () => {
    renderWithPermissions(<CategoriesView />, ALL);

    const row = (await screen.findAllByText("Serums")).map((el) => el.closest("tr")).find(Boolean)!;
    expect(row.textContent).toContain("CAT-7");
    expect(row.textContent).toContain("SER");
    expect(row.textContent).toContain("Skincare");
    expect(row.textContent).toContain("Active");
    const tree = await screen.findByRole("list", { name: "Category hierarchy" });
    const items = within(tree).getAllByRole("listitem");
    expect(items.map((item) => item.textContent?.split(/\d/)[0]?.trim())).toEqual(["SkincareSKN", "SerumsSER"]);
    expect(screen.queryByRole("link", { name: CREATE_LIKE })).toBeNull();
    expect(screen.queryByRole("button", { name: /edit|delete/i })).toBeNull();
  });

  it("lists brands with product counts and no create/edit/delete", async () => {
    renderWithPermissions(<BrandsView />, ALL);

    const row = (await screen.findByText("Ore Lab")).closest("tr")!;
    expect(row.textContent).toContain("7");
    expect(screen.getByRole("note", { name: "Managed by INBUCO" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: CREATE_LIKE })).toBeNull();
    expect(screen.queryByRole("button", { name: /edit|delete/i })).toBeNull();
  });
});

describe("Inventory and branches", () => {
  it("separates ERP available, reserved and sellable, with no stock adjustment", async () => {
    renderWithPermissions(<InventoryView />, ALL);

    for (const header of ["ERP available", "Reserved (local)", "Sellable", "Low stock at"]) {
      expect(screen.getByRole("columnheader", { name: header })).toBeTruthy();
    }
    const row = (await screen.findByRole("link", { name: "Hydra Serum" })).closest("tr")!;
    const cells = within(row).getAllByRole("cell").map((cell) => cell.textContent);
    expect(cells).toContain("12");
    expect(cells).toContain("3");
    expect(within(row).getByRole("link", { name: "Hydra Serum" }).getAttribute("href")).toBe(`/inventory/${PRODUCT_ID}`);
    expect(screen.queryByRole("button", { name: /adjust/i })).toBeNull();
  });

  it("shows per-branch stock and the reservation history on the product page", async () => {
    renderWithPermissions(<InventoryDetailView productId={PRODUCT_ID} />, ALL);

    expect(await screen.findByRole("table", { name: "Stock per branch" })).toBeTruthy();
    const history = screen.getByRole("region", { name: "Reservation history" });
    expect(within(history).getByText("Reserved (order)")).toBeTruthy();
    expect(within(history).getByText("-3")).toBeTruthy();
    expect(getProductMovements).toHaveBeenCalledWith(PRODUCT_ID, { page: 1, limit: 15 });
    expect(screen.queryByRole("button", { name: /adjust/i })).toBeNull();
  });

  it("lists ERP branches for admins with orders access only", async () => {
    renderWithPermissions(<BranchesView />, { fullAccess: false, codes: new Set(["ORDERS_VIEW"]) });

    const row = (await screen.findByText("Olaya")).closest("tr")!;
    expect(row.textContent).toContain("Default");
    expect(row.textContent).toContain("RY01");
    expect(row.textContent).toContain("BR-1");
    expect(within(screen.getByText("Malqa").closest("tr")!).getByText("Inactive")).toBeTruthy();
  });

  it("denies branches without orders or inventory access", () => {
    renderWithPermissions(<BranchesView />, { fullAccess: false, codes: new Set(["PRODUCTS_VIEW"]) });
    expect(screen.getByText("You don't have access to branches")).toBeTruthy();
    expect(getBranches).not.toHaveBeenCalled();
  });
});

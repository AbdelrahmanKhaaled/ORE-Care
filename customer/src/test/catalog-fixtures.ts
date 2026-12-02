import type {
  BrandDetail,
  CategoryDetail,
  CategoryTreeNode,
  Paginated,
  ProductDetail,
  ProductListItem,
} from "@/types/catalog";

/** ERP category tree: Cleansers (no children) and Serums with one subcategory. */
export const categories: CategoryTreeNode[] = [
  {
    id: "cat-1",
    name: "Cleansers",
    nameAr: "غسول",
    nameEn: "Cleansers",
    slug: "cleansers",
    description: "Gentle washes",
    imageUrl: "https://cdn.test/cleansers.jpg",
    productCount: 8,
    parentId: null,
    sortOrder: 1,
    children: [],
  },
  {
    id: "cat-2",
    name: "Serums",
    nameAr: "سيروم",
    nameEn: "Serums",
    slug: "serums",
    description: "Targeted actives",
    imageUrl: null,
    productCount: 9,
    parentId: null,
    sortOrder: 2,
    children: [
      {
        id: "cat-3",
        name: "Vitamin C",
        nameAr: "فيتامين سي",
        nameEn: "Vitamin C",
        slug: "vitamin-c",
        description: null,
        imageUrl: null,
        productCount: 3,
        parentId: "cat-2",
        sortOrder: 1,
        children: [],
      },
    ],
  },
];

export const serumsDetail: CategoryDetail = {
  id: "cat-2",
  name: "Serums",
  nameAr: "سيروم",
  nameEn: "Serums",
  slug: "serums",
  description: "Targeted actives",
  imageUrl: null,
  productCount: 9,
  parentId: null,
  sortOrder: 2,
  isActive: true,
  parent: null,
  children: [{ id: "cat-3", name: "Vitamin C", nameAr: "فيتامين سي", nameEn: "Vitamin C", slug: "vitamin-c", description: null, imageUrl: null }],
};

export const brand: BrandDetail = {
  id: "brand-1",
  name: "CeraVe",
  slug: "cerave",
  logoUrl: "https://cdn.test/cerave-logo.png",
  bannerUrl: "https://cdn.test/cerave-banner.png",
  tagline: "Developed with Dermatologists",
  description: "Ceramide care",
  productCount: 8,
  sortOrder: 1,
  isActive: true,
};

const cleansersRef = { id: "cat-1", name: "Cleansers", nameAr: "غسول", nameEn: "Cleansers", slug: "cleansers" };

/** In stock, discounted through the ERP compare-at price (430, was 480). */
export function product(overrides: Partial<ProductListItem> = {}): ProductListItem {
  return {
    id: "prod-1",
    // Renaming a fixture renames its English name too; only the default product has an Arabic name.
    name: overrides.name ?? "Hydrating Cleanser",
    nameAr: overrides.name ? null : "غسول مرطب",
    nameEn: overrides.name ?? "Hydrating Cleanser",
    slug: "hydrating-cleanser",
    sku: "CRV-HYD-236",
    barcode: "6221000000011",
    shortDescription: "Non-foaming lotion cleanser",
    price: 430,
    regularPrice: 430,
    salePrice: null,
    compareAtPrice: 480,
    onSale: false,
    currency: "SAR",
    sizeValue: 236,
    sizeUnit: "ML",
    inStock: true,
    availableQuantity: 20,
    ratingAvg: 4.8,
    ratingCount: 12,
    isFeatured: false,
    brand: { id: "brand-1", name: "CeraVe", slug: "cerave" },
    categories: [cleansersRef],
    primaryImage: "https://cdn.test/cleanser.jpg",
    ...overrides,
  };
}

/** One product, one price, one stock level (INBUCO products have no variants). */
export function productDetail(overrides: Partial<ProductDetail> = {}): ProductDetail {
  return {
    id: "prod-1",
    // Renaming a fixture renames its English name too; only the default product has an Arabic name.
    name: overrides.name ?? "Hydrating Cleanser",
    nameAr: overrides.name ? null : "غسول مرطب",
    nameEn: overrides.name ?? "Hydrating Cleanser",
    slug: "hydrating-cleanser",
    sku: "CRV-HYD-236",
    barcode: "6221000000011",
    shortDescription: "Non-foaming lotion cleanser",
    description: "Cleanses without disrupting the skin barrier.",
    descriptionAr: "ينظف دون الإضرار بحاجز البشرة.",
    descriptionEn: "Cleanses without disrupting the skin barrier.",
    howToUse: "Massage onto damp skin and rinse.",
    ingredients: "Aqua, Glycerin, Ceramide NP",
    keyIngredient: "Ceramides",
    isFeatured: true,
    ratingAvg: 4.8,
    ratingCount: 12,
    purchaseCount: 40,
    price: 430,
    regularPrice: 430,
    salePrice: null,
    compareAtPrice: 480,
    onSale: false,
    currency: "SAR",
    sizeValue: 236,
    sizeUnit: "ML",
    inStock: true,
    stockStatus: "IN_STOCK",
    availableQuantity: 20,
    brand: { id: "brand-1", name: "CeraVe", slug: "cerave", logoUrl: null },
    categories: [cleansersRef],
    images: [
      { id: "img-2", url: "https://cdn.test/cleanser-side.jpg", altText: null, isPrimary: false, sortOrder: 1 },
      { id: "img-1", url: "https://cdn.test/cleanser.jpg", altText: "Hydrating Cleanser bottle", isPrimary: true, sortOrder: 0 },
    ],
    skinTypes: [{ id: "st-1", code: "DRY", name: "Dry Skin" }],
    skinConcerns: [{ id: "sc-1", code: "DRYNESS", name: "Dryness" }],
    beautyGoals: [],
    createdAt: "2026-09-29T10:00:00.000Z",
    ...overrides,
  };
}

/** Overrides that make a product sold out. */
export const SOLD_OUT = { inStock: false, availableQuantity: 0 } as const;

export function page(items: ProductListItem[], overrides: Partial<Paginated<ProductListItem>["pagination"]> = {}): Paginated<ProductListItem> {
  return {
    items,
    pagination: { page: 1, limit: 12, total: items.length, totalPages: items.length > 0 ? 1 : 0, ...overrides },
  };
}

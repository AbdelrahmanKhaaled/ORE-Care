import type {
  BrandDetail,
  CategoryDetail,
  CategorySummary,
  Paginated,
  ProductDetail,
  ProductListItem,
  ProductVariant,
} from "@/types/catalog";

export const categories: CategorySummary[] = [
  { id: "cat-1", name: "Cleansers", slug: "cleansers", description: "Gentle washes", imageUrl: "https://cdn.test/cleansers.jpg", productCount: 8 },
  { id: "cat-2", name: "Serums", slug: "serums", description: "Targeted actives", imageUrl: null, productCount: 9 },
];

export const serumsDetail: CategoryDetail = {
  ...categories[1]!,
  parentId: null,
  sortOrder: 2,
  isActive: true,
  parent: null,
  children: [{ id: "cat-3", name: "Vitamin C", slug: "vitamin-c", description: null, imageUrl: null }],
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

export function product(overrides: Partial<ProductListItem> = {}): ProductListItem {
  return {
    id: "prod-1",
    name: "Hydrating Cleanser",
    slug: "hydrating-cleanser",
    shortDescription: "Non-foaming lotion cleanser",
    price: 430,
    compareAtPrice: 480,
    ratingAvg: 4.8,
    ratingCount: 12,
    isFeatured: false,
    brand: { id: "brand-1", name: "CeraVe", slug: "cerave" },
    categories: [{ id: "cat-1", name: "Cleansers", slug: "cleansers" }],
    primaryImage: "https://cdn.test/cleanser.jpg",
    hasMultipleVariants: false,
    ...overrides,
  };
}

export function variant(overrides: Partial<ProductVariant> = {}): ProductVariant {
  return {
    id: "var-236",
    sku: "CRV-HYD-236",
    sizeValue: 236,
    sizeUnit: "ML",
    price: 430,
    compareAtPrice: 480,
    isActive: true,
    stockStatus: "IN_STOCK",
    availableQuantity: 20,
    ...overrides,
  };
}

/** Two sizes: 236 ml (in stock, discounted) and 473 ml (only 3 left). */
export function productDetail(overrides: Partial<ProductDetail> = {}): ProductDetail {
  return {
    id: "prod-1",
    name: "Hydrating Cleanser",
    slug: "hydrating-cleanser",
    shortDescription: "Non-foaming lotion cleanser",
    description: "Cleanses without disrupting the skin barrier.",
    howToUse: "Massage onto damp skin and rinse.",
    ingredients: "Aqua, Glycerin, Ceramide NP",
    keyIngredient: "Ceramides",
    isFeatured: true,
    ratingAvg: 4.8,
    ratingCount: 12,
    purchaseCount: 40,
    brand: { id: "brand-1", name: "CeraVe", slug: "cerave", logoUrl: null },
    categories: [{ id: "cat-1", name: "Cleansers", slug: "cleansers" }],
    images: [
      { id: "img-2", url: "https://cdn.test/cleanser-side.jpg", altText: null, isPrimary: false, sortOrder: 1 },
      { id: "img-1", url: "https://cdn.test/cleanser.jpg", altText: "Hydrating Cleanser bottle", isPrimary: true, sortOrder: 0 },
    ],
    variants: [
      variant(),
      variant({ id: "var-473", sku: "CRV-HYD-473", sizeValue: 473, price: 690, compareAtPrice: null, stockStatus: "LOW_STOCK", availableQuantity: 3 }),
    ],
    skinTypes: [{ id: "st-1", code: "DRY", name: "Dry Skin" }],
    skinConcerns: [{ id: "sc-1", code: "DRYNESS", name: "Dryness" }],
    beautyGoals: [],
    createdAt: "2026-09-29T10:00:00.000Z",
    ...overrides,
  };
}

export function page(items: ProductListItem[], overrides: Partial<Paginated<ProductListItem>["pagination"]> = {}): Paginated<ProductListItem> {
  return {
    items,
    pagination: { page: 1, limit: 12, total: items.length, totalPages: items.length > 0 ? 1 : 0, ...overrides },
  };
}

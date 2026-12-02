import type { CustomerProfile } from "@/types/auth";
import type { WishlistItem } from "@/types/wishlist";

export function customerProfile(overrides: Partial<CustomerProfile> = {}): CustomerProfile {
  return {
    id: "user-1",
    fullName: "Nour Hassan",
    phoneE164: "+201000000011",
    phoneCountryCode: "+20",
    phoneNumber: "1000000011",
    email: null,
    role: "CUSTOMER",
    status: "ACTIVE",
    phoneVerifiedAt: "2026-09-01T10:00:00.000Z",
    avatarUrl: null,
    gender: null,
    dateOfBirth: null,
    preferredAreaId: null,
    createdAt: "2026-09-01T10:00:00.000Z",
    updatedAt: "2026-09-01T10:00:00.000Z",
    ...overrides,
  };
}

/** A saved product in stock: 236 ml, 430 SAR (was 480). */
export function wishlistItem(overrides: Partial<WishlistItem> = {}): WishlistItem {
  return {
    productId: "prod-1",
    name: "Hydrating Cleanser",
    slug: "hydrating-cleanser",
    shortDescription: "Gentle daily cleanser",
    isFeatured: false,
    sku: "CRV-HYD-236",
    brand: { id: "brand-1", name: "CeraVe", slug: "cerave" },
    primaryImage: "https://cdn.test/cleanser.jpg",
    sizeValue: 236,
    sizeUnit: "ML",
    price: 430,
    regularPrice: 430,
    salePrice: null,
    compareAtPrice: 480,
    onSale: false,
    currency: "SAR",
    ratingAvg: 4.8,
    ratingCount: 12,
    stockStatus: "IN_STOCK",
    inStock: true,
    availableQuantity: 20,
    availability: "IN_STOCK",
    addedAt: "2026-10-01T10:00:00.000Z",
    ...overrides,
  };
}

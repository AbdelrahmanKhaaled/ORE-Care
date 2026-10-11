import { variant } from "@/test/catalog-fixtures";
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

/** A saved product with two sizes: 236 ml (430, was 480) and 473 ml (only 3 left). */
export function wishlistItem(overrides: Partial<WishlistItem> = {}): WishlistItem {
  return {
    productId: "prod-1",
    name: "Hydrating Cleanser",
    slug: "hydrating-cleanser",
    shortDescription: "Gentle daily cleanser",
    isFeatured: false,
    brand: { id: "brand-1", name: "CeraVe", slug: "cerave" },
    primaryImage: "https://cdn.test/cleanser.jpg",
    minPrice: 430,
    compareAtPrice: 480,
    ratingAvg: 4.8,
    ratingCount: 12,
    hasMultipleVariants: true,
    variants: [
      variant(),
      variant({ id: "var-473", sku: "CRV-HYD-473", sizeValue: 473, price: 690, compareAtPrice: null, stockStatus: "LOW_STOCK", availableQuantity: 3 }),
    ],
    availability: "IN_STOCK",
    addedAt: "2026-10-01T10:00:00.000Z",
    ...overrides,
  };
}

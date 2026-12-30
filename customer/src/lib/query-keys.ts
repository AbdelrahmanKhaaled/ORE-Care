import type { ProductQuery } from "@/types/catalog";
import type { NotificationFilter } from "@/types/notification";
import type { OrderScope } from "@/types/order";

/** Every customer-specific key starts with `customer`, so a sign-out can drop them all. */
export const queryKeys = {
  customer: {
    all: ["customer"] as const,
    profile: () => ["customer", "profile"] as const,
    wishlist: () => ["customer", "wishlist"] as const,
    cart: () => ["customer", "cart"] as const,
    addresses: () => ["customer", "addresses"] as const,
    deliveryAreas: () => ["customer", "delivery-areas"] as const,
    /** Keyed by the cart's lines and the points applied, so either change prices the order again. */
    checkoutPreview: (addressId: string, cartSignature: string, loyaltyPoints: number) =>
      ["customer", "checkout-preview", addressId, cartSignature, loyaltyPoints] as const,
    /** Prefix of every checkout quote. */
    checkoutPreviewAll: () => ["customer", "checkout-preview"] as const,
    /** Prefix of the balance and every history page. */
    loyalty: () => ["customer", "loyalty"] as const,
    loyaltySummary: () => ["customer", "loyalty", "summary"] as const,
    loyaltyHistory: (page: number) => ["customer", "loyalty", "history", page] as const,
    /** Prefix of every order list and detail key. */
    orders: () => ["customer", "orders"] as const,
    orderList: (scope: OrderScope, page: number) => ["customer", "orders", "list", scope, page] as const,
    order: (id: string) => ["customer", "orders", "detail", id] as const,
    /** Under `orders()` so an order status event refreshes it too. */
    orderRefunds: (id: string) => ["customer", "orders", "refunds", id] as const,
    skinProfile: () => ["customer", "skin-profile"] as const,
    ownedProducts: () => ["customer", "owned-products"] as const,
    ownedProductSuggestions: () => ["customer", "owned-products", "suggestions"] as const,
    skinPrivacy: () => ["customer", "skin-privacy"] as const,
    /** Prefix of every analysis list and detail key. */
    skinAnalyses: () => ["customer", "skin-analysis"] as const,
    skinAnalysisList: () => ["customer", "skin-analysis", "list"] as const,
    skinAnalysis: (id: string) => ["customer", "skin-analysis", "detail", id] as const,
    /** Prefix of every list of recommendations, for guests too: signing in or out asks again. */
    recommendations: () => ["customer", "recommendations"] as const,
    homeSections: (viewer: string | null) => ["customer", "recommendations", "home", viewer] as const,
    productSections: (viewer: string | null, productId: string) => ["customer", "recommendations", "product", viewer, productId] as const,
    section: (viewer: string | null, section: string) => ["customer", "recommendations", "section", viewer, section] as const,
    /** Prefix of every routine key; each depends on the answers, owned products and privacy choice. */
    routines: () => ["customer", "routines"] as const,
    routine: () => ["customer", "routines", "current"] as const,
    routineList: () => ["customer", "routines", "list"] as const,
    routineDetails: () => ["customer", "routines", "detail"] as const,
    routineById: (id: string) => ["customer", "routines", "detail", id] as const,
    routineAlternatives: (id: string, stepId: string) => ["customer", "routines", "alternatives", id, stepId] as const,
    /** Prefix of every notification list and the unread count. */
    notifications: () => ["customer", "notifications"] as const,
    notificationLists: () => ["customer", "notifications", "list"] as const,
    notificationList: (filter: NotificationFilter, page: number) => ["customer", "notifications", "list", filter, page] as const,
    unreadNotifications: () => ["customer", "notifications", "unread-count"] as const,
  },
  /** Which optional features have been released. */
  features: () => ["features"] as const,
  /** The published skin questionnaire. */
  skinQuestionnaire: () => ["skin-questionnaire"] as const,
  ingredientSearch: (search: string) => ["skin-questionnaire", "ingredients", search] as const,
  /** Public catalog data, shared by guests and customers. */
  catalog: {
    all: ["catalog"] as const,
    categories: () => ["catalog", "categories"] as const,
    category: (slug: string) => ["catalog", "categories", slug] as const,
    brands: () => ["catalog", "brands"] as const,
    brand: (slug: string) => ["catalog", "brands", slug] as const,
    products: (query: ProductQuery) => ["catalog", "products", query] as const,
    product: (slug: string) => ["catalog", "product", slug] as const,
    productReviews: (productId: string) => ["catalog", "product-reviews", productId] as const,
  },
} as const;

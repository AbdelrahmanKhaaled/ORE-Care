import { searchHref } from "@/features/catalog/lib/catalog-routes";
import { displayName } from "@/features/catalog/lib/localized-text";
import { effectiveCompareAtPrice } from "@/features/catalog/lib/pricing";
import { discountPercent } from "@/lib/format";
import type { CategorySummary, ProductListItem, ProductQuery } from "@/types/catalog";

/**
 * The catalog API has no "featured" or "on sale" filter, so the Home page reads one page of
 * best sellers and derives the Best Sellers tab and the promo saving from it.
 */
export const HOME_SPOTLIGHT_QUERY: ProductQuery = { page: 1, limit: 24, sort: "popularity" };
export const HOME_FEATURED_SIZE = 5;
export const HOME_CATEGORY_TABS = 3;

export interface FeaturedTab {
  id: string;
  label: string;
  /** Null for Best Sellers, which reuses the spotlight request. */
  query: ProductQuery | null;
  viewAllHref: string;
}

/** Best Sellers and New Arrivals, then the first catalog categories. */
export function featuredTabs(categories: CategorySummary[] | undefined): FeaturedTab[] {
  return [
    { id: "best-sellers", label: "Best Sellers", query: null, viewAllHref: searchHref({ sort: "popularity" }) },
    {
      id: "new-arrivals",
      label: "New Arrivals",
      query: { page: 1, limit: HOME_FEATURED_SIZE, sort: "newest" },
      viewAllHref: searchHref({ sort: "newest" }),
    },
    ...(categories ?? []).slice(0, HOME_CATEGORY_TABS).map((category) => ({
      id: `category-${category.slug}`,
      label: displayName(category),
      query: { page: 1, limit: HOME_FEATURED_SIZE, sort: "popularity" as const, category: category.slug },
      viewAllHref: searchHref({ sort: "popularity", category: category.slug }),
    })),
  ];
}

/** Featured products first (in popularity order), topped up with other best sellers. */
export function pickFeatured(products: ProductListItem[], size = HOME_FEATURED_SIZE): ProductListItem[] {
  const featured = products.filter((product) => product.isFeatured);
  const rest = products.filter((product) => !product.isFeatured);
  return [...featured, ...rest].slice(0, size);
}

/** The deepest real saving in the list, or null when nothing is discounted. */
export function bestDiscount(products: ProductListItem[]): number | null {
  const best = Math.max(0, ...products.map((product) => discountPercent(product.price, effectiveCompareAtPrice(product)) ?? 0));
  return best > 0 ? best : null;
}

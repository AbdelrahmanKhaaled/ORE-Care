"use client";

import { PackageSearch, SearchX } from "lucide-react";
import { useCallback, useRef } from "react";

import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { FilterChips, type FilterOption } from "@/features/catalog/components/filter-chips";
import { Pagination } from "@/features/catalog/components/pagination";
import { ProductGrid, ProductGridSkeleton } from "@/features/catalog/components/product-grid";
import { SearchField } from "@/features/catalog/components/search-field";
import { SelectField } from "@/features/catalog/components/select-field";
import { useProducts } from "@/features/catalog/hooks/use-catalog";
import { useProductFilters } from "@/features/catalog/hooks/use-product-filters";
import {
  DEFAULT_SORT,
  PRODUCTS_PAGE_SIZE,
  SORT_OPTIONS,
  buildProductQuery,
  hasActiveFilters,
  type ProductScope,
} from "@/features/catalog/lib/product-filters";
import { formatCount } from "@/lib/format";
import { markOpenedFromSearch } from "@/features/recommendations/lib/events";
import { cn } from "@/lib/utils";

interface ProductBrowserProps {
  /** Fixed filters of the page (the category or brand being browsed). */
  scope?: ProductScope;
  /** Chips that set the `category` filter; omitted when the page has none to offer. */
  categoryOptions?: FilterOption[];
  categoryLabel?: string;
  /** Options for the `brand` select; omitted on brand stores. */
  brandOptions?: FilterOption[];
  searchPlaceholder: string;
  /** Accessible name of the results list, e.g. "Serums products". */
  resultsLabel: string;
  className?: string;
}

/**
 * Search, filter, sort and paginate `GET /catalog/products` with URL state. Category results,
 * brand stores and search all use it, and the Products phase can reuse it as-is.
 */
export function ProductBrowser({
  scope,
  categoryOptions,
  categoryLabel = "Filter by category",
  brandOptions,
  searchPlaceholder,
  resultsLabel,
  className,
}: ProductBrowserProps) {
  const { filters, update } = useProductFilters();
  const query = buildProductQuery(filters, scope);
  const products = useProducts(query);
  const resultsRef = useRef<HTMLElement>(null);

  const onSearch = useCallback((search: string) => update({ search }, { replace: true }), [update]);

  const changePage = (page: number) => {
    update({ page });
    resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const clearFilters = () => update({ search: "", category: null, brand: null, sort: DEFAULT_SORT });
  const filtered = hasActiveFilters(filters);
  const data = products.data;

  return (
    <div className={cn("flex flex-col gap-5", className)}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SearchField
          value={filters.search}
          onSearch={onSearch}
          label="Search products"
          placeholder={searchPlaceholder}
          className="lg:max-w-md"
        />
        <div className="flex items-center gap-2 max-sm:[&>*]:min-w-0 max-sm:[&>*]:flex-1 sm:gap-4 lg:ml-auto">
          {brandOptions ? (
            <SelectField
              label="Brand"
              value={filters.brand ?? ""}
              options={brandOptions.map((option) => ({ value: option.value ?? "", label: option.label }))}
              onChange={(brand) => update({ brand: brand || null })}
              compactLabel
            />
          ) : null}
          <SelectField
            label="Sort by"
            value={filters.sort}
            options={SORT_OPTIONS}
            onChange={(sort) => update({ sort })}
            compactLabel
          />
        </div>
      </div>

      {categoryOptions && categoryOptions.length > 1 ? (
        <FilterChips
          label={categoryLabel}
          options={categoryOptions}
          value={filters.category}
          onChange={(category) => update({ category })}
        />
      ) : null}

      <section ref={resultsRef} aria-label={resultsLabel} className="flex scroll-mt-28 flex-col gap-5">
        <div className="flex min-h-9 items-center justify-between gap-3">
          {data ? (
            <p className="text-sm font-semibold text-ink-soft" aria-live="polite">
              {formatCount(data.pagination.total, "product")}
              {filters.search ? <span className="font-normal text-muted"> for “{filters.search}”</span> : null}
            </p>
          ) : (
            <Skeleton className="h-4 w-28" />
          )}
          {filtered ? (
            <Button variant="link" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          ) : null}
        </div>

        {products.isError ? (
          <ErrorState
            title="Products didn't load"
            description="We couldn't load these products right now. Please try again."
            onRetry={() => void products.refetch()}
            retrying={products.isFetching}
          />
        ) : !data ? (
          <ProductGridSkeleton count={PRODUCTS_PAGE_SIZE} />
        ) : data.items.length === 0 ? (
          data.pagination.total > 0 ? (
            <EmptyState
              icon={PackageSearch}
              title="This page is empty"
              description="There are fewer pages of results than this link expects."
              action={<Button onClick={() => update({ page: 1 })}>Back to first page</Button>}
            />
          ) : filtered ? (
            <EmptyState
              icon={SearchX}
              title="No products match"
              description="Try another search term or remove a filter to see more products."
              action={<Button onClick={clearFilters}>Clear filters</Button>}
            />
          ) : (
            <EmptyState
              icon={PackageSearch}
              title="No products here yet"
              description="New arrivals are on their way. Explore other categories in the meantime."
              action={<ButtonLink href="/categories">Browse categories</ButtonLink>}
            />
          )
        ) : (
          <div
            aria-busy={products.isPlaceholderData || undefined}
            className={cn("transition-opacity duration-200", products.isPlaceholderData && "pointer-events-none opacity-60")}
          >
            <ProductGrid products={data.items} eagerCount={4} onOpen={query.search ? (product) => markOpenedFromSearch(product.slug) : undefined} />
          </div>
        )}

        {data && !products.isError ? (
          <Pagination
            page={data.pagination.page}
            totalPages={data.pagination.totalPages}
            onPageChange={changePage}
            disabled={products.isPlaceholderData}
            className="pt-4"
          />
        ) : null}
      </section>
    </div>
  );
}

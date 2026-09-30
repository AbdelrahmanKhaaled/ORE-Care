"use client";

import { FilterXIcon } from "lucide-react";
import { SearchInput, FilterSelect } from "@/design-system/components/inputs";
import { BrandButton } from "@/design-system/components/buttons";
import { useBrands } from "@/features/brands/hooks/use-brands";
import { useCategories } from "@/features/categories/hooks/use-categories";
import type { ProductStatus } from "@/types/admin";
import type { ProductFilterValues } from "../types/product.types";

export const EMPTY_PRODUCT_FILTERS: ProductFilterValues = { search: "", status: "", brandId: "", categoryId: "" };

export function ProductFilters({
  value,
  onChange,
}: {
  value: ProductFilterValues;
  onChange: (next: ProductFilterValues) => void;
}) {
  const brandsQuery = useBrands({ limit: 100 });
  const categoriesQuery = useCategories({ limit: 100 });
  const hasFilters = Boolean(value.search || value.status || value.brandId || value.categoryId);

  function update<K extends keyof ProductFilterValues>(key: K, next: ProductFilterValues[K]) {
    onChange({ ...value, [key]: next });
  }

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <SearchInput
        value={value.search}
        onChange={(next) => update("search", next)}
        placeholder="Search by product name or SKU"
        wrapperClassName="w-full lg:max-w-sm"
      />

      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <FilterSelect
          label="Status"
          value={value.status}
          onChange={(e) => update("status", e.target.value as ProductStatus | "")}
        >
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="DRAFT">Draft</option>
          <option value="ARCHIVED">Archived</option>
        </FilterSelect>

        <FilterSelect
          label="Brand"
          value={value.brandId}
          onChange={(e) => update("brandId", e.target.value)}
          disabled={brandsQuery.isPending}
          className="max-w-44"
        >
          <option value="">All brands</option>
          {(brandsQuery.data?.items ?? []).map((brand) => (
            <option key={brand.id} value={brand.id}>
              {brand.name}
            </option>
          ))}
        </FilterSelect>

        <FilterSelect
          label="Category"
          value={value.categoryId}
          onChange={(e) => update("categoryId", e.target.value)}
          disabled={categoriesQuery.isPending}
          className="max-w-44"
        >
          <option value="">All categories</option>
          {(categoriesQuery.data?.items ?? []).map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </FilterSelect>

        {hasFilters ? (
          <BrandButton
            variant="ghost"
            size="sm"
            onClick={() => onChange(EMPTY_PRODUCT_FILTERS)}
            leftIcon={<FilterXIcon className="size-3.5" />}
          >
            Clear
          </BrandButton>
        ) : null}
      </div>
    </div>
  );
}

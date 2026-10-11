import type { ReactNode } from "react";

import { ProductCard, ProductCardSkeleton } from "@/features/catalog/components/product-card";
import { cn } from "@/lib/utils";
import type { ProductListItem } from "@/types/catalog";

const gridClass = "grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4";

interface ProductGridProps {
  products: ProductListItem[];
  dealTone?: "brand" | "deal";
  /** Number of leading cards whose images load eagerly (above the fold). */
  eagerCount?: number;
  className?: string;
  "aria-label"?: string;
  renderFooter?: (product: ProductListItem) => ReactNode;
  onWishlistToggle?: (product: ProductListItem, wasSaved: boolean) => void;
}

export function ProductGrid({
  products,
  dealTone,
  eagerCount = 0,
  className,
  "aria-label": label,
  renderFooter,
  onWishlistToggle,
}: ProductGridProps) {
  return (
    <ul className={cn(gridClass, className)} aria-label={label}>
      {products.map((product, index) => (
        <li key={product.id}>
          <ProductCard
            product={product}
            dealTone={dealTone}
            eagerImage={index < eagerCount}
            footer={renderFooter?.(product)}
            onWishlistToggle={onWishlistToggle ? (wasSaved) => onWishlistToggle(product, wasSaved) : undefined}
          />
        </li>
      ))}
    </ul>
  );
}

export function ProductGridSkeleton({ count = 8, className, label = "Loading products" }: { count?: number; className?: string; label?: string }) {
  return (
    <div role="status" aria-label={label} className={cn(gridClass, className)}>
      {Array.from({ length: count }, (_, index) => (
        <ProductCardSkeleton key={index} />
      ))}
    </div>
  );
}

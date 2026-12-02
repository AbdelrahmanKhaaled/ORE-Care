import { discountPercent, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

interface PriceProps {
  price: number;
  /** Struck-through price; shown only when it is above `price` (see `effectiveCompareAtPrice`). */
  compareAtPrice: number | null;
  className?: string;
}

export function Price({ price, compareAtPrice, className }: PriceProps) {
  const discounted = discountPercent(price, compareAtPrice) !== null;

  return (
    <p className={cn("flex flex-wrap items-baseline gap-x-2 gap-y-0.5", className)}>
      <span className="text-lg leading-none font-bold tracking-tight text-ink sm:text-xl">
        {discounted ? <span className="sr-only">Sale price </span> : null}
        {formatPrice(price)}
      </span>
      {discounted && compareAtPrice ? (
        <span className="text-sm leading-none font-medium text-subtle line-through">
          <span className="sr-only">Original price </span>
          {formatPrice(compareAtPrice)}
        </span>
      ) : null}
    </p>
  );
}

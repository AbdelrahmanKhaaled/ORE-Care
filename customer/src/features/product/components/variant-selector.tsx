"use client";

import { useId } from "react";

import { isPurchasable, variantLabel } from "@/features/product/lib/product-detail";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ProductVariant } from "@/types/catalog";

interface VariantSelectorProps {
  variants: ProductVariant[];
  selectedId: string | null;
  onSelect: (variantId: string) => void;
  /** Shown after an add is attempted with no size chosen. */
  invalid?: boolean;
}

function stockLine(variant: ProductVariant): { text: string; tone: "ok" | "low" | "out" } {
  if (!isPurchasable(variant)) return { text: "Out of stock", tone: "out" };
  if (variant.stockStatus === "LOW_STOCK") return { text: `Only ${variant.availableQuantity} left`, tone: "low" };
  return { text: "In stock", tone: "ok" };
}

/**
 * Native radio cards: arrow keys move between sizes and screen readers announce size, price and
 * stock. Sold-out sizes stay selectable so customers can see they exist, but cannot be added.
 */
export function VariantSelector({ variants, selectedId, onSelect, invalid = false }: VariantSelectorProps) {
  const name = useId();
  const hintId = useId();

  return (
    <fieldset aria-describedby={invalid ? hintId : undefined} className="flex flex-col gap-3">
      <legend className="mb-3 flex w-full items-baseline justify-between gap-3 text-sm font-bold text-ink">
        Size
        {invalid ? (
          <span id={hintId} role="alert" className="text-[0.8125rem] font-semibold text-danger">
            Choose a size to continue
          </span>
        ) : null}
      </legend>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3">
        {variants.map((variant, index) => {
          const stock = stockLine(variant);
          const checked = variant.id === selectedId;
          return (
            <label
              key={variant.id}
              className={cn(
                "relative flex cursor-pointer flex-col gap-1 rounded-field border-2 bg-surface px-3.5 py-3 transition-[border-color,background-color,box-shadow] duration-200 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-500",
                checked ? "border-brand-600 bg-brand-50 shadow-soft" : "border-line-strong hover:border-brand-300",
                invalid && !checked && "border-danger/50",
                stock.tone === "out" && !checked && "bg-canvas",
              )}
            >
              <input
                type="radio"
                name={name}
                value={variant.id}
                checked={checked}
                onChange={() => onSelect(variant.id)}
                className="sr-only"
              />
              <span className={cn("text-[0.9375rem] font-bold", stock.tone === "out" ? "text-muted line-through decoration-1" : "text-ink")}>
                {variantLabel(variant, index)}
              </span>
              <span className="text-sm font-semibold text-brand-700">{formatPrice(variant.price)}</span>
              <span
                className={cn(
                  "text-xs font-semibold",
                  stock.tone === "ok" && "text-success",
                  stock.tone === "low" && "text-warning",
                  stock.tone === "out" && "text-danger",
                )}
              >
                {stock.text}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

"use client";

import { useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Heart, ShoppingCart, Sparkles, Truck } from "lucide-react";
import { useState } from "react";

import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useAddToCart } from "@/features/cart/hooks/use-cart";
import { CONTINUE_SHOPPING_HREF } from "@/features/cart/components/order-summary";
import { PageIntro } from "@/features/catalog/components/page-intro";
import { ProductGrid, ProductGridSkeleton } from "@/features/catalog/components/product-grid";
import { useWishlist } from "@/features/catalog/hooks/use-wishlist";
import { SelectBox } from "@/features/checkout/components/address-form";
import { isPurchasable, variantLabel } from "@/features/product/lib/product-detail";
import { addToCartProblem, confirmedItems, toProductListItem } from "@/features/wishlist/lib/wishlist";
import { formatCount, formatPrice } from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import type { WishlistItem } from "@/types/wishlist";

export function WishlistView() {
  const wishlist = useWishlist();
  const [announcement, setAnnouncement] = useState("");

  const items = wishlist.data ? confirmedItems(wishlist.data.items) : [];
  const byId = new Map(items.map((item) => [item.productId, item]));

  return (
    <>
      <PageIntro
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Wishlist" }]}
        overline="Personal collection"
        title={
          <>
            My <span className="text-brand-gradient italic">wishlist</span>
          </>
        }
        description={
          wishlist.data && items.length > 0
            ? `${formatCount(items.length, "saved product")}. Add them to your cart whenever you're ready.`
            : "Products you love, saved for later. Keep track of stock and price changes."
        }
        aside={
          <div className="relative rounded-3xl border border-white/80 bg-white/90 p-5 sm:p-6 shadow-soft backdrop-blur-md transition-transform hover:-translate-y-0.5">
            <div className="flex items-center justify-between border-b border-line/60 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 items-center justify-center rounded-full bg-rose-50 text-rose-600">
                  <Heart className="size-4.5 fill-rose-500 text-rose-500" />
                </div>
                <div>
                  <p className="text-sm font-bold text-ink">Wishlist Benefits</p>
                  <p className="text-xs text-muted">Your curated beauty cabinet</p>
                </div>
              </div>
              <span className="rounded-full bg-brand-100/80 px-2.5 py-1 text-xs font-bold text-brand-700">
                {formatCount(items.length, "Item")}
              </span>
            </div>

            <ul className="flex flex-col gap-2.5 pt-3.5 text-xs text-muted">
              <li className="flex items-center gap-2.5">
                <BadgeCheck className="size-4 text-brand-600 shrink-0" />
                <span>Instant 1-click transfer to shopping cart</span>
              </li>
              <li className="flex items-center gap-2.5">
                <Sparkles className="size-4 text-brand-600 shrink-0" />
                <span>Automatic stock & availability tracking</span>
              </li>
              <li className="flex items-center gap-2.5">
                <Truck className="size-4 text-brand-600 shrink-0" />
                <span>Free delivery on eligible orders over 150 SAR</span>
              </li>
            </ul>
          </div>
        }
      />

      <div className="container-page flex flex-col gap-6 py-8 sm:py-12 pb-32 md:pb-20">
        <p role="status" aria-live="polite" className="sr-only">
          {announcement}
        </p>

      {wishlist.data ? (
        items.length === 0 ? (
          <EmptyState
            icon={Heart}
            title="Your wishlist is empty"
            description="Tap the heart on any product to save it here for later."
            action={
              <ButtonLink href={CONTINUE_SHOPPING_HREF} size="lg">
                Continue shopping
              </ButtonLink>
            }
          />
        ) : (
          <ProductGrid
            aria-label="Saved products"
            products={items.map(toProductListItem)}
            eagerCount={4}
            onWishlistToggle={(product, wasSaved) => {
              if (wasSaved) setAnnouncement(`${product.name} removed from your wishlist.`);
            }}
            renderFooter={(product) => {
              const item = byId.get(product.id);
              return item ? <WishlistCartAction item={item} onAnnounce={setAnnouncement} /> : null;
            }}
          />
        )
      ) : wishlist.isError ? (
        <ErrorState
          title="Your wishlist didn't load"
          description="We couldn't load your saved products right now. Please try again."
          onRetry={() => void wishlist.refetch()}
          retrying={wishlist.isFetching}
        />
      ) : (
        <ProductGridSkeleton count={4} label="Loading your wishlist" />
      )}
      </div>
    </>
  );
}

type Feedback = { tone: "success" | "danger"; text: string } | null;

/** Size choice, stock and Add to Cart for one saved product; sold-out sizes can't be chosen. */
export function WishlistCartAction({ item, onAnnounce }: { item: WishlistItem; onAnnounce: (message: string) => void }) {
  const client = useQueryClient();
  const addToCart = useAddToCart();
  const sizes = item.variants;
  const [variantId, setVariantId] = useState(sizes.length === 1 ? (sizes[0]?.id ?? "") : "");
  const [missingSize, setMissingSize] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const selectId = `wishlist-size-${item.productId}`;
  const feedbackId = `wishlist-feedback-${item.productId}`;
  const selected = sizes.find((variant) => variant.id === variantId) ?? null;
  const available = sizes.some(isPurchasable);

  if (item.availability === "UNAVAILABLE" || sizes.length === 0) {
    return <p className="text-xs font-semibold text-muted">No longer available</p>;
  }

  if (!available) {
    return (
      <Button size="sm" block disabled>
        Out of stock
      </Button>
    );
  }

  const onAdd = () => {
    if (addToCart.isPending) return;
    if (!selected) {
      setMissingSize(true);
      onAnnounce(`Choose a size for ${item.name} first.`);
      return;
    }
    if (!isPurchasable(selected)) return;
    setFeedback(null);
    const label = variantLabel(selected, sizes.indexOf(selected));
    addToCart.mutate(
      { variantId: selected.id, quantity: 1 },
      {
        onSuccess: (cart) => {
          const text = `Added to cart · ${formatCount(cart.summary.totalItems, "item")} in your cart`;
          setFeedback({ tone: "success", text });
          onAnnounce(`${item.name} (${label}) added to your cart. Your cart now has ${formatCount(cart.summary.totalItems, "item")}.`);
          notifySuccess("Added to your cart", `${item.name} (${label})`);
        },
        onError: (error) => {
          const problem = addToCartProblem(error);
          setFeedback({ tone: "danger", text: problem.message });
          onAnnounce(problem.message);
          if (problem.refresh) void client.invalidateQueries({ queryKey: queryKeys.customer.wishlist() });
        },
      },
    );
  };

  return (
    <>
      {sizes.length > 1 ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={selectId} className="sr-only">
            Size for {item.name}
          </label>
          <SelectBox
            id={selectId}
            value={variantId}
            onChange={(value) => {
              setVariantId(value);
              setMissingSize(false);
              setFeedback(null);
            }}
            invalid={missingSize}
            describedById={missingSize || feedback ? feedbackId : undefined}
          >
            <option value="">Choose a size</option>
            {sizes.map((variant, index) => (
              <option key={variant.id} value={variant.id} disabled={!isPurchasable(variant)}>
                {variantLabel(variant, index)} · {formatPrice(variant.price)}
                {isPurchasable(variant) ? "" : " · Sold out"}
              </option>
            ))}
          </SelectBox>
        </div>
      ) : selected ? (
        <p className="text-xs text-muted">
          Size <span className="font-semibold text-ink-soft">{variantLabel(selected)}</span>
          {selected.stockStatus === "LOW_STOCK" ? <span className="font-semibold text-warning"> · Only {selected.availableQuantity} left</span> : null}
        </p>
      ) : null}
      <Button
        size="sm"
        variant="primary"
        block
        onClick={onAdd}
        aria-disabled={addToCart.isPending || undefined}
        aria-busy={addToCart.isPending || undefined}
        aria-label={`${addToCart.isPending ? "Adding…" : "Add to cart"}: ${item.name}`}
        className="group h-10 rounded-full px-5 text-xs font-bold sm:text-sm shadow-soft hover:shadow-glow transition-all"
      >
        {addToCart.isPending ? <Spinner /> : null}
        <span>{addToCart.isPending ? "Adding…" : "Add to cart"}</span>
        {!addToCart.isPending ? (
          <ShoppingCart
            aria-hidden="true"
            className="size-4 shrink-0 transition-transform duration-200 group-hover:scale-110"
          />
        ) : null}
      </Button>
      {missingSize ? (
        <p id={feedbackId} role="alert" className="text-xs font-semibold text-danger">
          Choose a size first
        </p>
      ) : feedback ? (
        <p id={feedbackId} className={cn("text-xs font-semibold", feedback.tone === "success" ? "text-success" : "text-danger")}>
          {feedback.text}
        </p>
      ) : null}
    </>
  );
}

export function WishlistPageSkeleton() {
  return (
    <>
      <PageIntro
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Wishlist" }]}
        overline="Personal collection"
        title={null}
        description={<Skeleton className="h-4 w-72 max-w-full" />}
      />
      <div className="container-page flex flex-col gap-6 py-8 sm:py-12 pb-32">
        <ProductGridSkeleton count={4} label="Loading your wishlist" />
      </div>
    </>
  );
}

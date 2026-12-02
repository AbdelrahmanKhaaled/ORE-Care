"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Heart, MessageSquareHeart, Star } from "lucide-react";
import { type FormEvent, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Spinner } from "@/components/ui/spinner";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { useReviewOrder } from "@/features/orders/hooks/use-orders";
import {
  RATING_LABELS,
  REVIEW_COMMENT_MAX,
  REVIEW_COMMENT_MIN,
  formatOrderDate,
  orderActionError,
} from "@/features/orders/lib/orders";
import { queryKeys } from "@/lib/query-keys";
import { notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { isApiError } from "@/types/api-error";
import type { OrderDetail, OrderItem, OrderReview } from "@/types/order";

export function Stars({ rating, className }: { rating: number; className?: string }) {
  return (
    <span role="img" aria-label={`${rating} out of 5 stars`} className={cn("inline-flex gap-0.5", className)}>
      {Array.from({ length: 5 }, (_, index) => (
        <Star
          key={index}
          aria-hidden="true"
          className={cn("size-4", index < rating ? "fill-rating text-rating" : "fill-lavender-strong text-lavender-strong")}
        />
      ))}
    </span>
  );
}

/** Order-wide rating, shown for orders rated before products were rated one by one. */
export function OrderReviewCard({ review }: { review: OrderReview }) {
  return (
    <section aria-labelledby="order-review-heading" className="flex flex-col gap-2 rounded-panel border border-line bg-surface p-5 shadow-soft">
      <h2 id="order-review-heading" className="text-base font-bold text-ink">
        Your rating
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <Stars rating={review.rating} />
        <span className="text-sm font-semibold text-ink-soft">{RATING_LABELS[review.rating]}</span>
      </div>
      {review.comment ? <p className="text-sm break-words text-ink-soft">“{review.comment}”</p> : null}
      <p className="text-xs text-muted">Rated on {formatOrderDate(review.createdAt)}</p>
    </section>
  );
}

/** The customer's review of one product, under that product in "Items ordered". */
export function OrderItemReview({ review }: { review: OrderReview }) {
  return (
    <div className="flex flex-col gap-1 rounded-card bg-lavender/70 px-3 py-2">
      <span className="flex flex-wrap items-center gap-2">
        <span className="sr-only">Your review: </span>
        <Stars rating={review.rating} className="[&_svg]:size-3.5" />
        <span className="text-xs font-semibold text-brand-700">{RATING_LABELS[review.rating]}</span>
      </span>
      {review.comment ? <p className="text-xs break-words text-ink-soft">“{review.comment}”</p> : null}
    </div>
  );
}

type RatedProduct = Pick<OrderItem, "productName" | "brandName" | "sizeLabel" | "imageUrl"> & { productId: string };

/** One entry per product: a product ordered in two sizes is rated once. */
export function reviewableProducts(order: OrderDetail): RatedProduct[] {
  const seen = new Set<string>();
  return order.items.flatMap((item) => {
    if (!item.productId || seen.has(item.productId)) return [];
    seen.add(item.productId);
    return [{ productId: item.productId, productName: item.productName, brandName: item.brandName, sizeLabel: item.sizeLabel, imageUrl: item.imageUrl }];
  });
}

interface Draft {
  rating: number;
  comment: string;
}

type DraftErrors = Record<string, { rating?: string; comment?: string }>;

/** "Rate your order": each product gets its own stars and feedback; only offered when the backend says `canReview`. */
export function RateOrder({ order, onAnnounce }: { order: OrderDetail; onAnnounce: (message: string) => void }) {
  const client = useQueryClient();
  const review = useReviewOrder(order.id);
  const products = reviewableProducts(order);
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [errors, setErrors] = useState<DraftErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  if (products.length === 0) return null;

  const draftOf = (productId: string): Draft => drafts[productId] ?? { rating: 0, comment: "" };
  const update = (productId: string, patch: Partial<Draft>, clear: keyof Draft) => {
    setDrafts((current) => ({ ...current, [productId]: { ...draftOf(productId), ...current[productId], ...patch } }));
    setErrors((current) => (current[productId]?.[clear] ? { ...current, [productId]: { ...current[productId], [clear]: undefined } } : current));
  };

  const close = () => {
    if (review.isPending) return;
    setOpen(false);
    setFormError(null);
    setErrors({});
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (review.isPending) return;

    const nextErrors: DraftErrors = {};
    for (const product of products) {
      const draft = draftOf(product.productId);
      const trimmed = draft.comment.trim();
      const issue: DraftErrors[string] = {};
      if (draft.rating < 1 || draft.rating > 5) issue.rating = "Choose a rating from 1 to 5 stars.";
      if (trimmed && trimmed.length < REVIEW_COMMENT_MIN) issue.comment = `Write at least ${REVIEW_COMMENT_MIN} characters, or leave it empty.`;
      if (issue.rating || issue.comment) nextErrors[product.productId] = issue;
    }
    setErrors(nextErrors);
    const firstInvalid = products.find((product) => nextErrors[product.productId]);
    if (firstInvalid) {
      const message = products.length > 1 ? "Rate every product before submitting." : "Choose a rating from 1 to 5 stars.";
      setFormError(message);
      onAnnounce(message);
      return;
    }

    setFormError(null);
    onAnnounce("Saving your ratings…");
    review.mutate(
      {
        items: products.map((product) => {
          const draft = draftOf(product.productId);
          const comment = draft.comment.trim();
          return { productId: product.productId, rating: draft.rating, ...(comment ? { comment } : {}) };
        }),
      },
      {
        onSuccess: () => {
          setOpen(false);
          onAnnounce("Thanks! Your ratings were saved.");
          notifySuccess("Thanks for your rating", "Your reviews now appear on each product's page.");
        },
        onError: (failure) => {
          const message = orderActionError(failure, "review");
          setFormError(message);
          onAnnounce(message);
          if (isApiError(failure) && failure.errors.length > 0) {
            const fieldErrors: DraftErrors = {};
            for (const issue of failure.errors) {
              const [, index, field] = issue.path.split(".");
              const product = index === undefined ? undefined : products[Number(index)];
              if (product && (field === "rating" || field === "comment")) {
                fieldErrors[product.productId] = { ...fieldErrors[product.productId], [field]: issue.message };
              }
            }
            setErrors(fieldErrors);
          }
          if (isApiError(failure) && (failure.status === 404 || failure.status === 409)) {
            void client.invalidateQueries({ queryKey: queryKeys.customer.order(order.id) });
          }
        },
      },
    );
  };

  return (
    <>
      <Button block onClick={() => setOpen(true)}>
        <Star aria-hidden="true" />
        {products.length > 1 ? "Rate your products" : "Rate your order"}
      </Button>
      <Modal open={open} onClose={close} labelledBy="rate-order-title" describedBy="rate-order-order" className="sm:max-w-xl">
        <form noValidate onSubmit={submit} className="flex flex-col gap-5">
          <div className="flex flex-col items-center gap-2 text-center">
            <span aria-hidden="true" className="relative flex size-20 items-center justify-center rounded-full bg-lavender">
              <MessageSquareHeart className="size-9 text-brand-600" strokeWidth={1.6} />
              <Heart className="absolute top-2.5 right-1.5 size-4.5 fill-deal/70 text-deal/70" />
            </span>
            <h2 id="rate-order-title" className="text-2xl font-bold tracking-tight text-ink">
              How was your order?
            </h2>
            <p id="rate-order-order" className="text-sm font-semibold text-brand-700">
              Order #{order.orderNumber}
            </p>
            {order.completedAt ? <p className="text-sm font-medium text-success">Delivered {formatOrderDate(order.completedAt)}</p> : null}
            <p className="text-xs text-muted">
              Each rating is published on the product&apos;s page and replaces any earlier review you wrote for it.
            </p>
          </div>

          {formError ? <Alert tone="danger">{formError}</Alert> : null}

          <ol className="flex flex-col gap-4">
            {products.map((product, index) => (
              <ProductRatingField
                key={product.productId}
                product={product}
                index={index}
                draft={draftOf(product.productId)}
                errors={errors[product.productId]}
                onRate={(rating) => update(product.productId, { rating }, "rating")}
                onComment={(comment) => update(product.productId, { comment }, "comment")}
              />
            ))}
          </ol>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={close} aria-disabled={review.isPending || undefined}>
              Not now
            </Button>
            <Button type="submit" size="lg" aria-disabled={review.isPending || undefined} aria-busy={review.isPending || undefined}>
              {review.isPending ? <Spinner /> : null}
              {review.isPending ? "Saving…" : "Submit rating"}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

function ProductRatingField({
  product,
  index,
  draft,
  errors,
  onRate,
  onComment,
}: {
  product: RatedProduct;
  index: number;
  draft: Draft;
  errors: DraftErrors[string] | undefined;
  onRate: (rating: number) => void;
  onComment: (comment: string) => void;
}) {
  const id = `rate-product-${index}`;
  return (
    <li className="flex flex-col gap-3 rounded-panel border border-brand-200 bg-[linear-gradient(180deg,var(--color-surface),var(--color-lavender))] p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <span className="relative size-14 shrink-0 overflow-hidden rounded-card bg-lavender">
          <CatalogImage src={product.imageUrl} alt="" sizes="56px" />
        </span>
        <span className="flex min-w-0 flex-col">
          {product.brandName ? <span className="truncate text-xs font-semibold tracking-wide text-muted uppercase">{product.brandName}</span> : null}
          <span id={`${id}-name`} className="line-clamp-2 text-sm leading-snug font-bold text-ink">
            {product.productName}
          </span>
          {product.sizeLabel ? <span className="text-xs text-muted">{product.sizeLabel}</span> : null}
        </span>
      </div>

      <fieldset aria-describedby={errors?.rating ? `${id}-rating-error` : undefined} className="flex flex-col items-center gap-1.5">
        <legend className="sr-only">Rate {product.productName}</legend>
        <div className="flex gap-1.5">
          {[1, 2, 3, 4, 5].map((value) => (
            <label key={value} className="cursor-pointer rounded-full p-0.5 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-brand-500">
              <input
                type="radio"
                name={`${id}-rating`}
                value={value}
                checked={draft.rating === value}
                onChange={() => onRate(value)}
                className="sr-only"
              />
              <span className="sr-only">
                {value} {value === 1 ? "star" : "stars"}, {RATING_LABELS[value]}
              </span>
              <Star
                aria-hidden="true"
                className={cn(
                  "size-8 transition-transform hover:scale-110 sm:size-9",
                  value <= draft.rating ? "fill-rating text-rating" : "fill-lavender-strong text-brand-200",
                )}
              />
            </label>
          ))}
        </div>
        <p aria-live="polite" className={cn("text-sm font-bold", draft.rating > 0 ? "text-brand-700" : "text-muted")}>
          {draft.rating > 0 ? RATING_LABELS[draft.rating] : "Tap a star to rate"}
        </p>
        {errors?.rating ? (
          <p id={`${id}-rating-error`} role="alert" className="text-[0.8125rem] font-medium text-danger">
            {errors.rating}
          </p>
        ) : null}
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-comment`} className="text-sm font-semibold text-ink">
          Your feedback <span className="font-normal text-muted">(optional)</span>
        </label>
        <textarea
          id={`${id}-comment`}
          value={draft.comment}
          onChange={(event) => onComment(event.target.value)}
          maxLength={REVIEW_COMMENT_MAX}
          rows={2}
          placeholder={`What did you think of ${product.productName}?`}
          aria-invalid={errors?.comment ? true : undefined}
          aria-describedby={errors?.comment ? `${id}-comment-error` : undefined}
          className="w-full resize-y rounded-field border border-line-strong bg-surface px-4 py-2.5 text-sm text-ink outline-none placeholder:text-subtle hover:border-brand-300 focus-visible:border-brand-500 focus-visible:shadow-[0_0_0_4px_rgb(115_90_228/0.14)] aria-invalid:border-danger"
        />
        {errors?.comment ? (
          <p id={`${id}-comment-error`} className="text-[0.8125rem] font-medium text-danger">
            {errors.comment}
          </p>
        ) : null}
      </div>
    </li>
  );
}

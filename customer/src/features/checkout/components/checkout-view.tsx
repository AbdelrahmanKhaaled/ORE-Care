"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronLeft, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { CouponForm } from "@/features/cart/components/coupon-form";
import { CONTINUE_SHOPPING_HREF } from "@/features/cart/components/order-summary";
import { fetchFreshCart, useCart } from "@/features/cart/hooks/use-cart";
import { hasInvalidCoupon, isCheckoutReady } from "@/features/cart/lib/cart";
import { AddressStep } from "@/features/checkout/components/address-step";
import { CheckoutActionButton, CheckoutSummary } from "@/features/checkout/components/checkout-summary";
import { LoyaltyPointsSection } from "@/features/checkout/components/loyalty-points-section";
import { ReviewStep, ReviewStepSkeleton } from "@/features/checkout/components/review-step";
import {
  addressById,
  useAddresses,
  useOrderPreview,
  usePlaceOrder,
} from "@/features/checkout/hooks/use-checkout";
import {
  type CheckoutProblem,
  NOTES_MAX_LENGTH,
  cartSignature,
  checkoutProblem,
  initialAddressId,
  isDeliverable,
  successPath,
} from "@/features/checkout/lib/checkout";
import { formatPrice } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import type { Cart } from "@/types/cart";
import type { PaymentMethod } from "@/types/order";

const CART_HREF = "/cart";
const BACK_LINK_CLASS =
  "inline-flex w-fit items-center gap-1 rounded-full text-sm font-semibold text-muted hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";
type Step = "address" | "review";

export function CheckoutView() {
  const cart = useCart();
  const placeOrder = usePlaceOrder();

  // After a successful order the cart is emptied before navigation lands; don't flash the empty state.
  if (placeOrder.isPending || placeOrder.isSuccess) {
    if (placeOrder.isSuccess || !cart.data || cart.data.items.length === 0) return <Redirecting />;
  }

  if (cart.data) {
    if (cart.data.items.length === 0) return <CheckoutEmpty />;
    return <CheckoutFlow cart={cart.data} placeOrder={placeOrder} />;
  }
  if (cart.isError) {
    return (
      <div className="container-page py-12">
        <ErrorState
          title="Checkout didn't load"
          description="We couldn't load your cart right now. Please try again."
          onRetry={() => void cart.refetch()}
          retrying={cart.isFetching}
        />
      </div>
    );
  }
  return <CheckoutSkeleton />;
}

interface CheckoutFlowProps {
  cart: Cart;
  placeOrder: ReturnType<typeof usePlaceOrder>;
}

function CheckoutFlow({ cart, placeOrder }: CheckoutFlowProps) {
  const router = useRouter();
  const client = useQueryClient();
  const addresses = useAddresses();
  const [fulfillmentType, setFulfillmentType] = useState<"DELIVERY" | "PICKUP">("DELIVERY");
  const pickup = fulfillmentType === "PICKUP";
  const [step, setStep] = useState<Step>("address");
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [addressNotice, setAddressNotice] = useState<string | null>(null);
  const [paymentChoice, setPaymentChoice] = useState<PaymentMethod | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [loyaltyPoints, setLoyaltyPoints] = useState(0);
  const [loyaltyNotice, setLoyaltyNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<CheckoutProblem | null>(null);
  const [placing, setPlacing] = useState(false);
  const [actionVisible, setActionVisible] = useState(true);
  const submittingRef = useRef(false);
  const actionRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const ready = isCheckoutReady(cart);
  const signature = cartSignature(cart);
  const selectedId = chosenId ?? initialAddressId(addresses.data ?? []);
  const selected = addressById(addresses.data, selectedId);
  const preview = useOrderPreview(step === "review" && ready ? selectedId : null, signature, loyaltyPoints, fulfillmentType);
  const previewData = preview.data ?? null;
  const previewProblem = preview.isError && !preview.isFetching ? checkoutProblem(preview.error) : null;
  const recalculating = preview.isPlaceholderData;

  // The balance or the total changed since the points were applied: price the order without them.
  if (previewProblem?.kind === "loyalty" && loyaltyPoints > 0) {
    setLoyaltyPoints(0);
    setLoyaltyNotice(previewProblem.message);
  }
  const couponRefused = previewProblem?.kind === "coupon";

  // A refused coupon: reload the cart so the coupon form shows why and offers to remove it.
  useEffect(() => {
    if (couponRefused) void client.invalidateQueries({ queryKey: queryKeys.customer.cart() });
  }, [couponRefused, client]);
  const paymentMethod =
    paymentChoice && previewData?.paymentMethods.includes(paymentChoice) ? paymentChoice : (previewData?.paymentMethods[0] ?? null);
  const busy = placing || placeOrder.isPending;

  useEffect(() => {
    const node = actionRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setActionVisible(entry?.isIntersecting ?? true), {
      rootMargin: "0px 0px -80px 0px",
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [step]);

  const goTo = (next: Step) => {
    setStep(next);
    setProblem(null);
    window.scrollTo?.({ top: 0, behavior: "smooth" });
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  const backToAddresses = (notice: string | null) => {
    setAddressNotice(notice);
    void client.invalidateQueries({ queryKey: queryKeys.customer.addresses() });
    goTo("address");
  };

  const continueToReview = () => {
    if (pickup) { goTo("review"); return; }
    if (!selected) {
      setAddressNotice("Choose a delivery address or add a new one to continue.");
      return;
    }
    if (!isDeliverable(selected)) {
      setAddressNotice("We don't deliver to this address yet. Choose another address.");
      return;
    }
    setAddressNotice(null);
    goTo("review");
  };

  const toggleLoyalty = (enabled: boolean) => {
    setLoyaltyNotice(null);
    setLoyaltyPoints(enabled ? (previewData?.loyalty.maxRedeemablePoints ?? 0) : 0);
  };

  const fail = (next: CheckoutProblem) => {
    setProblem(next);
    if (next.kind === "address") {
      backToAddresses(next.message);
      return;
    }
    if (next.kind === "loyalty") {
      setLoyaltyPoints(0);
      void client.invalidateQueries({ queryKey: queryKeys.customer.loyalty() });
      void client.invalidateQueries({ queryKey: ["customer", "checkout-preview"] });
      return;
    }
    if (next.kind === "coupon") {
      void client.invalidateQueries({ queryKey: queryKeys.customer.cart() });
      void client.invalidateQueries({ queryKey: queryKeys.customer.checkoutPreviewAll() });
      return;
    }
    if (next.kind === "cart-items" || next.kind === "cart-changed" || next.kind === "cart-empty") {
      void client.invalidateQueries({ queryKey: queryKeys.customer.cart() });
    }
  };

  /** Re-checks everything the backend will check, then places the order exactly once. */
  const submit = async () => {
    if (submittingRef.current || placeOrder.isPending) return;
    setProblem(null);
    setPaymentError(null);

    if (!pickup && (!selected || !isDeliverable(selected))) {
      backToAddresses("Choose a delivery address to place your order.");
      return;
    }
    if (!previewData || recalculating) return;
    if (!paymentMethod || !previewData.paymentMethods.includes(paymentMethod)) {
      setPaymentError("Choose a payment method.");
      return;
    }
    if (notes.length > NOTES_MAX_LENGTH) return;

    submittingRef.current = true;
    setPlacing(true);
    let placed = false;
    try {
      const fresh = await fetchFreshCart(client);
      if (fresh.items.length === 0) {
        setProblem({ kind: "cart-empty", message: "Your cart is empty." });
        return;
      }
      if (!isCheckoutReady(fresh)) {
        setProblem({
          kind: "cart-items",
          message: "Some items changed since you opened checkout. Review your cart before placing the order.",
        });
        return;
      }
      if (cartSignature(fresh) !== signature) {
        setProblem({ kind: "cart-changed", message: "Your cart changed. Check the updated total, then place your order." });
        return;
      }
      if (hasInvalidCoupon(fresh)) {
        setProblem({ kind: "coupon", message: "Your coupon no longer applies. Remove it to place your order." });
        return;
      }

      const pointsApplied = previewData.loyalty.pointsApplied;
      const order = await placeOrder.mutateAsync({
        ...(pickup && { fulfillmentType }),
        ...(pickup ? {} : { addressId: selected!.id }),
        notes: notes.trim() || undefined,
        ...(pointsApplied > 0 && { loyaltyPoints: pointsApplied }),
        couponCode: previewData.coupon?.code ?? null,
      });
      placed = true;
      router.replace(successPath(order.id));
    } catch (error) {
      fail(checkoutProblem(error));
    } finally {
      // Stay locked once placed: the page is navigating away and a second click must not reorder.
      if (!placed) {
        submittingRef.current = false;
        setPlacing(false);
      }
    }
  };

  const onPlaceOrder = () => void submit();

  const cartProblem = problem && (problem.kind === "cart-items" || problem.kind === "cart-changed" || problem.kind === "cart-empty");

  let main: ReactNode;
  if (step === "address") {
    main = (
      <section aria-labelledby="address-step-heading" className="flex flex-col gap-4">
        <h2 id="address-step-heading" className="text-lg font-bold tracking-tight text-ink">
          {pickup ? "Collect your order" : "Where should we deliver?"}
        </h2>
        {pickup ? <p className="rounded-panel border border-line bg-surface p-5 text-muted">Our team will select your collection branch and notify you after confirmation.</p> : <AddressStep
          selectedId={selectedId}
          onSelect={(id) => {
            setChosenId(id);
            setAddressNotice(null);
          }}
          notice={addressNotice}
        />}
      </section>
    );
  } else if (previewData) {
    main = (
      <ReviewStep
        preview={previewData}
        addressLabel={selected?.label ?? "Delivery address"}
        paymentMethod={paymentMethod}
        onPaymentMethod={(method) => {
          setPaymentChoice(method);
          setPaymentError(null);
        }}
        paymentError={paymentError}
        notes={notes}
        onNotes={setNotes}
        onChangeAddress={() => {
          if (!busy) backToAddresses(null);
        }}
        disabled={busy}
        loyalty={
          <LoyaltyPointsSection
            quote={previewData.loyalty}
            enabled={loyaltyPoints > 0}
            onToggle={toggleLoyalty}
            recalculating={recalculating}
            disabled={busy}
            notice={loyaltyNotice}
          />
        }
      />
    );
  } else if (previewProblem) {
    main = <PreviewProblem problem={previewProblem} onRetry={() => void preview.refetch()} onAddress={() => backToAddresses(previewProblem.message)} />;
  } else {
    main = <ReviewStepSkeleton />;
  }

  const action =
    step === "address" ? (
      <CheckoutActionButton
        label="Continue to review"
        compactLabel="Continue"
        busy={false}
        disabled={!ready || (!pickup && !addresses.data)}
        onClick={continueToReview}
        className="w-full"
      />
    ) : (
      <CheckoutActionButton
        label={previewData && !recalculating ? `Place order — ${formatPrice(previewData.totalAmount)}` : "Place order"}
        compactLabel="Place order"
        busy={busy}
        disabled={!previewData || recalculating}
        onClick={onPlaceOrder}
        className="w-full"
      />
    );

  return (
    <div className="container-page flex flex-col gap-6 pt-6 pb-44 sm:gap-8 sm:pt-10 md:pb-32 lg:pb-20">
      <header className="flex flex-col gap-4">
        {step === "review" ? (
          <button
            type="button"
            onClick={() => {
              if (!busy) goTo("address");
            }}
            aria-disabled={busy || undefined}
            className={BACK_LINK_CLASS}
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
            Back to address
          </button>
        ) : (
          <Link href={CART_HREF} className={BACK_LINK_CLASS}>
            <ChevronLeft aria-hidden="true" className="size-4" />
            Back to cart
          </Link>
        )}
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold tracking-tight text-ink outline-none sm:text-3xl">
          {step === "address" ? pickup ? "Branch pickup" : "Delivery address" : "Review your order"}
        </h1>
        <CheckoutSteps step={step} />
        <fieldset disabled={busy} className="flex gap-4"><legend className="mb-2 font-semibold">Fulfillment</legend>
          {(["DELIVERY", "PICKUP"] as const).map((type) => <label key={type} className="flex items-center gap-2"><input type="radio" name="fulfillment" checked={fulfillmentType === type} onChange={() => { setFulfillmentType(type); setLoyaltyPoints(0); setProblem(null); goTo("address"); }} />{type === "PICKUP" ? "Pickup" : "Delivery"}</label>)}
        </fieldset>
      </header>

      {!ready ? (
        <Alert tone="warning" title="Some items need your attention">
          Stock or availability changed for items in your cart.{" "}
          <Link href={CART_HREF} className="font-semibold underline underline-offset-2">
            Review your cart
          </Link>{" "}
          to continue.
        </Alert>
      ) : null}
      {problem && problem.kind !== "address" ? (
        <Alert tone="danger" className="animate-fade-in">
          {problem.message}
          {cartProblem && problem.kind !== "cart-changed" ? (
            <>
              {" "}
              <Link href={CART_HREF} className="font-semibold underline underline-offset-2">
                Go to cart
              </Link>
            </>
          ) : null}
        </Alert>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="min-w-0 lg:col-span-7 xl:col-span-8">{main}</div>
        <div className="min-w-0 lg:sticky lg:top-28 lg:col-span-5 xl:col-span-4">
          <CheckoutSummary
            cart={cart}
            preview={step === "review" ? previewData : null}
            pricing={step === "review" && ((!previewData && !previewProblem) || recalculating)}
            action={action}
            actionRef={actionRef}
            coupon={<CouponForm cart={cart} busy={busy || recalculating} />}
          />
        </div>
      </div>

      {!actionVisible ? (
        <div className="fixed inset-x-3 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+4.75rem)] z-30 animate-fade-up md:bottom-4 lg:hidden">
          <div className="mx-auto flex max-w-xl items-center gap-4 rounded-full border border-line bg-surface/95 py-2 pr-2 pl-5 shadow-float backdrop-blur-xl">
            <div className="flex min-w-0 flex-col">
              <span className="text-[0.6875rem] font-semibold text-muted">{step === "review" && previewData ? "Total" : "Subtotal"}</span>
              <span className="truncate text-lg leading-tight font-bold text-brand-700">
                {formatPrice(step === "review" && previewData ? previewData.totalAmount : cart.summary.totalPrice)}
              </span>
            </div>
            <div className="ml-auto">
              {step === "address" ? (
                <CheckoutActionButton
                  label="Continue to review"
                  compactLabel="Continue"
                  busy={false}
                  disabled={!ready || !addresses.data}
                  onClick={continueToReview}
                  size="md"
                  className="px-5"
                />
              ) : (
                <CheckoutActionButton
                  label="Place order"
                  compactLabel="Place order"
                  busy={busy}
                  disabled={!previewData || recalculating}
                  onClick={onPlaceOrder}
                  size="md"
                  className="px-5"
                />
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CheckoutSteps({ step }: { step: Step }) {
  const steps: { id: Step | "cart"; label: string }[] = [
    { id: "cart", label: "Cart" },
    { id: "address", label: "Address" },
    { id: "review", label: "Review" },
  ];
  const current = steps.findIndex((item) => item.id === step);

  return (
    <ol aria-label="Checkout progress" className="flex items-center gap-2 text-sm">
      {steps.map((item, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li key={item.id} className="flex min-w-0 items-center gap-2" aria-current={active ? "step" : undefined}>
            <span
              className={
                done
                  ? "flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white"
                  : active
                    ? "flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-gradient font-bold text-white shadow-glow"
                    : "flex size-7 shrink-0 items-center justify-center rounded-full border border-line-strong font-semibold text-muted"
              }
            >
              {done ? <Check aria-hidden="true" className="size-4" /> : index + 1}
            </span>
            <span className={active ? "font-bold text-ink" : "font-medium text-muted"}>
              {item.label}
              {done ? <span className="sr-only"> (completed)</span> : null}
            </span>
            {index < steps.length - 1 ? <span aria-hidden="true" className="h-px w-6 bg-line-strong sm:w-12" /> : null}
          </li>
        );
      })}
    </ol>
  );
}

interface PreviewProblemProps {
  problem: CheckoutProblem;
  onRetry: () => void;
  onAddress: () => void;
}

function PreviewProblem({ problem, onRetry, onAddress }: PreviewProblemProps) {
  if (problem.kind === "address") {
    return (
      <Alert tone="danger" title="Choose another address">
        <span className="flex flex-col items-start gap-3">
          {problem.message}
          <Button variant="secondary" size="sm" onClick={onAddress}>
            Change address
          </Button>
        </span>
      </Alert>
    );
  }
  if (problem.kind === "coupon") {
    return (
      <Alert tone="warning" title="Your coupon can't be used" data-testid="checkout-coupon-problem">
        <span className="flex flex-col items-start gap-3">
          {problem.message}
          <span className="text-xs">Remove it in the order summary, or try another code.</span>
          <ButtonLink href={CART_HREF} variant="secondary" size="sm">
            Back to cart
          </ButtonLink>
        </span>
      </Alert>
    );
  }
  if (problem.kind === "cart-items" || problem.kind === "cart-empty" || problem.kind === "cart-changed") {
    return (
      <Alert tone="danger" title="Your cart needs attention">
        <span className="flex flex-col items-start gap-3">
          {problem.message}
          <ButtonLink href={CART_HREF} variant="secondary" size="sm">
            Review cart
          </ButtonLink>
        </span>
      </Alert>
    );
  }
  return (
    <ErrorState
      title="We couldn't calculate your order"
      description={problem.message.replace("place your order", "calculate your total")}
      onRetry={onRetry}
      className="py-6"
    />
  );
}

function Redirecting() {
  return (
    <div className="container-page flex min-h-[50vh] items-center justify-center py-16">
      <Spinner label="Taking you to your order confirmation…" />
    </div>
  );
}

function CheckoutEmpty() {
  return (
    <div className="container-page py-10 sm:py-16">
      <h1 className="sr-only">Checkout</h1>
      <EmptyState
        icon={ShoppingCart}
        title="Your cart is empty"
        description="Add a few favourites to your cart, then come back to check out."
        action={
          <ButtonLink href={CONTINUE_SHOPPING_HREF} size="lg">
            Explore products
          </ButtonLink>
        }
      />
    </div>
  );
}

export function CheckoutSkeleton() {
  return (
    <div role="status" aria-label="Loading checkout" className="container-page flex flex-col gap-6 pt-6 pb-44 sm:gap-8 sm:pt-10 lg:pb-20">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-7 w-72 max-w-full" />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="flex flex-col gap-3 lg:col-span-7 xl:col-span-8">
          <Skeleton className="h-36 rounded-panel" />
          <Skeleton className="h-36 rounded-panel" />
        </div>
        <Skeleton className="h-72 rounded-panel lg:col-span-5 xl:col-span-4" />
      </div>
    </div>
  );
}
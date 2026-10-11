"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarClockIcon, EyeIcon, GaugeIcon, TicketPercentIcon } from "lucide-react";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { FormField, ToggleSwitch, describedBy, fieldClass } from "@/components/shared/form-fields";
import { applyApiFieldErrors } from "@/lib/form-errors";
import { cn } from "@/lib/utils";
import { isApiError } from "@/types/api-error";
import { COUPON_CODE_MAX, COUPON_DESCRIPTION_MAX, COUPON_TYPES, couponFormSchema } from "../schemas/coupon.schema";
import type { CouponDetail, CouponFormValues } from "../types/coupon.types";
import { useCreateCoupon, useUpdateCoupon } from "../hooks/use-coupons";
import { COUPON_TYPE_LABEL, couponToFormValues, emptyCouponForm, toCouponPayload } from "../utils/coupon-format";

const FORM_ID = "coupon-form";
const FIELDS = Object.keys(emptyCouponForm());

const TYPE_HINT: Record<CouponFormValues["discountType"], string> = {
  PERCENTAGE: "A percentage of the products after product discounts, optionally capped.",
  FIXED_AMOUNT: "A fixed amount off the products, never more than the products cost.",
  FREE_DELIVERY: "Removes the delivery fee. Delivery is currently free, so this has no effect on totals yet.",
};

export function CouponForm({ coupon }: { coupon?: CouponDetail }) {
  const router = useRouter();
  const isEdit = Boolean(coupon);
  const codeLocked = Boolean(coupon && coupon.usage.redemptions + coupon.usage.cancelledRedemptions > 0);

  const {
    control,
    register,
    handleSubmit,
    setValue,
    setError,
    setFocus,
    formState: { errors, isDirty },
  } = useForm<CouponFormValues>({
    resolver: zodResolver(couponFormSchema),
    defaultValues: coupon ? couponToFormValues(coupon) : emptyCouponForm(),
    mode: "onTouched",
  });

  const createMutation = useCreateCoupon();
  const updateMutation = useUpdateCoupon();
  const isSubmitting = createMutation.isPending || updateMutation.isPending;
  const [discountType, isActive] = useWatch({ control, name: ["discountType", "isActive"] });

  function handleServerError(error: unknown) {
    if (applyApiFieldErrors(error, setError, FIELDS)) return;
    if (isApiError(error) && error.status === 409) {
      setError("code", { type: "server", message: error.message });
      setFocus("code");
    } else if (isApiError(error) && error.status === 422) {
      setError("root", { type: "server", message: error.errors[0]?.message ?? error.message });
    }
  }

  function onSubmit(values: CouponFormValues) {
    const payload = toCouponPayload(values, coupon);
    const onSuccess = (saved: CouponDetail) => router.push(`/coupons/${saved.id}`);
    if (coupon) {
      updateMutation.mutate({ id: coupon.id, payload }, { onSuccess, onError: handleServerError });
    } else {
      createMutation.mutate(payload, { onSuccess, onError: handleServerError });
    }
  }

  const valueHint =
    discountType === "PERCENTAGE" ? "Between 0.01 and 100." : discountType === "FIXED_AMOUNT" ? "In SAR, up to 2 decimals." : undefined;

  return (
    <form id={FORM_ID} noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-6">
          <SurfaceCard>
            <CardHeading icon={TicketPercentIcon} title="Coupon" description="The code customers type and what it gives." />
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <FormField
                id="coupon-code"
                label="Code"
                required
                error={errors.code?.message}
                hint={codeLocked ? "Locked: this coupon has already been used." : "Letters, numbers, dashes or underscores."}
              >
                <input
                  {...register("code")}
                  {...describedBy("coupon-code", errors.code?.message, "hint")}
                  maxLength={COUPON_CODE_MAX}
                  placeholder="e.g. SUMMER15"
                  autoComplete="off"
                  readOnly={codeLocked}
                  className={cn(fieldClass, "font-mono uppercase", codeLocked && "cursor-not-allowed opacity-70")}
                />
              </FormField>

              <FormField id="coupon-type" label="Type" required error={errors.discountType?.message} hint={TYPE_HINT[discountType]}>
                <select
                  {...register("discountType")}
                  {...describedBy("coupon-type", errors.discountType?.message, "hint")}
                  className={fieldClass}
                >
                  {COUPON_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {COUPON_TYPE_LABEL[type]}
                    </option>
                  ))}
                </select>
              </FormField>

              {discountType !== "FREE_DELIVERY" ? (
                <FormField
                  id="coupon-value"
                  label={discountType === "PERCENTAGE" ? "Percentage" : "Amount (SAR)"}
                  required
                  error={errors.discountValue?.message}
                  hint={valueHint}
                >
                  <input
                    {...register("discountValue")}
                    {...describedBy("coupon-value", errors.discountValue?.message, valueHint)}
                    inputMode="decimal"
                    placeholder={discountType === "PERCENTAGE" ? "15" : "50"}
                    className={fieldClass}
                  />
                </FormField>
              ) : null}

              {discountType === "PERCENTAGE" ? (
                <FormField
                  id="coupon-max"
                  label="Maximum discount (SAR)"
                  error={errors.maxDiscountAmount?.message}
                  hint="Optional cap on the discount."
                >
                  <input
                    {...register("maxDiscountAmount")}
                    {...describedBy("coupon-max", errors.maxDiscountAmount?.message, "hint")}
                    inputMode="decimal"
                    placeholder="No cap"
                    className={fieldClass}
                  />
                </FormField>
              ) : null}

              <FormField id="coupon-description" label="Internal note" error={errors.description?.message} className="sm:col-span-2">
                <textarea
                  {...register("description")}
                  {...describedBy("coupon-description", errors.description?.message)}
                  rows={2}
                  maxLength={COUPON_DESCRIPTION_MAX}
                  placeholder="Optional: what this coupon is for (admins only)"
                  className={fieldClass}
                />
              </FormField>
            </div>
          </SurfaceCard>

          <SurfaceCard>
            <CardHeading icon={GaugeIcon} title="Conditions & limits" description="Leave a field empty for no limit." tone="violet" />
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <FormField
                id="coupon-min-order"
                label="Minimum order (SAR)"
                error={errors.minOrderAmount?.message}
                hint="Products after product discounts."
              >
                <input
                  {...register("minOrderAmount")}
                  {...describedBy("coupon-min-order", errors.minOrderAmount?.message, "hint")}
                  inputMode="decimal"
                  placeholder="None"
                  className={fieldClass}
                />
              </FormField>
              <FormField id="coupon-limit" label="Usage limit" error={errors.usageLimitTotal?.message} hint="Total uses, all customers.">
                <input
                  {...register("usageLimitTotal")}
                  {...describedBy("coupon-limit", errors.usageLimitTotal?.message, "hint")}
                  inputMode="numeric"
                  placeholder="Unlimited"
                  className={fieldClass}
                />
              </FormField>
              <FormField
                id="coupon-per-user"
                label="Per-customer limit"
                error={errors.usageLimitPerUser?.message}
                hint="Uses per customer."
              >
                <input
                  {...register("usageLimitPerUser")}
                  {...describedBy("coupon-per-user", errors.usageLimitPerUser?.message, "hint")}
                  inputMode="numeric"
                  placeholder="Unlimited"
                  className={fieldClass}
                />
              </FormField>
            </div>
          </SurfaceCard>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <SurfaceCard>
            <CardHeading icon={EyeIcon} title="Availability" description="Whether customers can apply it." />
            <div className="mt-4">
              <ToggleSwitch
                id="coupon-active"
                checked={isActive}
                onChange={(checked) => setValue("isActive", checked, { shouldDirty: true })}
                label={isActive ? "Enabled" : "Disabled"}
                description="Disabled coupons are refused at the cart and at checkout."
              />
            </div>
          </SurfaceCard>

          <SurfaceCard>
            <CardHeading icon={CalendarClockIcon} title="Schedule" description="Optional; in your local time." tone="violet" />
            <div className="mt-4 flex flex-col gap-4">
              <FormField id="coupon-starts" label="Starts" error={errors.startsAt?.message} hint="Empty: valid immediately.">
                <input
                  {...register("startsAt")}
                  {...describedBy("coupon-starts", errors.startsAt?.message, "hint")}
                  type="datetime-local"
                  className={fieldClass}
                />
              </FormField>
              <FormField id="coupon-ends" label="Ends" error={errors.endsAt?.message} hint="Empty: never expires.">
                <input
                  {...register("endsAt")}
                  {...describedBy("coupon-ends", errors.endsAt?.message, "hint")}
                  type="datetime-local"
                  className={fieldClass}
                />
              </FormField>
            </div>
          </SurfaceCard>
        </div>
      </div>

      {errors.root?.message ? (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs font-medium text-destructive">
          {errors.root.message}
        </p>
      ) : null}

      <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/95 px-4 py-3 shadow-lg backdrop-blur-md">
        <p className="text-[11px] text-muted-foreground">
          {Object.keys(errors).length > 0
            ? "Fix the highlighted fields to continue."
            : isEdit && !isDirty
              ? "No unsaved changes."
              : "Fields marked * are required."}
        </p>
        <div className="flex items-center gap-2">
          <Link href={coupon ? `/coupons/${coupon.id}` : "/coupons"} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Cancel
          </Link>
          <BrandButton type="submit" form={FORM_ID} variant="primary" size="sm" isLoading={isSubmitting} disabled={isEdit && !isDirty}>
            {isEdit ? "Save changes" : "Create coupon"}
          </BrandButton>
        </div>
      </div>
    </form>
  );
}

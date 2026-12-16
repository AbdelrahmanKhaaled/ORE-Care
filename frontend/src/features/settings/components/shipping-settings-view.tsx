"use client";

import * as React from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { InfoIcon, SlidersHorizontalIcon, TruckIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { useCan } from "@/components/shared/can";
import { FormField, describedBy, fieldClass } from "@/components/shared/form-fields";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { BrandButton } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { applyApiFieldErrors } from "@/lib/form-errors";
import { formatDateTime, formatMoney } from "@/lib/format";
import { isApiError } from "@/types/api-error";
import type { ShippingSettings } from "@/types/admin";
import { useShippingSettings, useUpdateShippingSettings } from "../hooks/use-shipping-settings";
import {
  shippingSettingsFormSchema,
  toShippingFormValues,
  toShippingPayload,
  type ShippingSettingsFormValues,
} from "../schemas/shipping-settings.schema";

const FORM_ID = "shipping-settings-form";
const SERVER_FIELDS = ["shippingFee", "freeShippingThreshold"] as const;

export const SHIPPING_RULE_EXPLANATION =
  "Orders below the threshold pay the configured shipping fee. Orders at or above the threshold receive free shipping.";

export function ShippingSettingsView() {
  const query = useShippingSettings();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations"
        title="Shipping Settings"
        description="The delivery fee customers pay at checkout. The same rule applies to every region."
      />
      {query.isPending ? (
        <SkeletonCard />
      ) : query.isError ? (
        <ApiErrorState error={query.error} onRetry={() => void query.refetch()} isRetrying={query.isFetching} resource="shipping settings" />
      ) : (
        <ShippingSettingsContent settings={query.data} />
      )}
    </div>
  );
}

function ShippingSettingsContent({ settings }: { settings: ShippingSettings }) {
  const canUpdate = useCan("settings.update");
  const mutation = useUpdateShippingSettings();
  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<ShippingSettingsFormValues>({
    resolver: zodResolver(shippingSettingsFormSchema),
    defaultValues: toShippingFormValues(settings),
    mode: "onTouched",
  });

  // Show what the server stored (it may have normalized the amounts).
  React.useEffect(() => {
    reset(toShippingFormValues(settings));
  }, [settings, reset]);

  const [feeText, thresholdText] = useWatch({ control, name: ["shippingFee", "freeShippingThreshold"] });
  const parsed = shippingSettingsFormSchema.safeParse({ shippingFee: feeText, freeShippingThreshold: thresholdText });
  const draft = parsed.success ? toShippingPayload(parsed.data) : null;

  function onSubmit(values: ShippingSettingsFormValues) {
    mutation.mutate(toShippingPayload(values), {
      onError: (error) => {
        if (applyApiFieldErrors(error, setError, SERVER_FIELDS)) return;
        setError("root", {
          type: "server",
          message:
            isApiError(error) && error.status === 403
              ? "You do not have permission to change the shipping settings."
              : isApiError(error) && error.status !== 0
                ? error.message
                : "The settings couldn't be saved. Check your connection and try again.",
        });
      },
    });
  }

  const submitting = mutation.isPending;
  const currency = settings.currency;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <form id={FORM_ID} noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6">
        <SurfaceCard>
          <CardHeading icon={TruckIcon} title="Delivery fee" description={SHIPPING_RULE_EXPLANATION} />
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <FormField
              id="shipping-fee"
              label={`Shipping fee (${currency})`}
              required
              error={errors.shippingFee?.message}
              hint="Charged on delivery orders below the threshold."
            >
              <input
                {...register("shippingFee")}
                {...describedBy("shipping-fee", errors.shippingFee?.message, "hint")}
                inputMode="decimal"
                autoComplete="off"
                placeholder="20.00"
                disabled={!canUpdate || submitting}
                className={fieldClass}
              />
            </FormField>
            <FormField
              id="free-shipping-threshold"
              label={`Free shipping threshold (${currency})`}
              required
              error={errors.freeShippingThreshold?.message}
              hint="Products subtotal (after product discounts, before coupons and points) that ships free."
            >
              <input
                {...register("freeShippingThreshold")}
                {...describedBy("free-shipping-threshold", errors.freeShippingThreshold?.message, "hint")}
                inputMode="decimal"
                autoComplete="off"
                placeholder="150.00"
                disabled={!canUpdate || submitting}
                className={fieldClass}
              />
            </FormField>
          </div>

          {errors.root?.message ? (
            <p role="alert" className="mt-4 text-xs font-medium text-destructive">
              {errors.root.message}
            </p>
          ) : null}

          {canUpdate ? (
            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <BrandButton
                variant="ghost"
                size="sm"
                disabled={!isDirty || submitting}
                onClick={() => reset(toShippingFormValues(settings))}
              >
                Discard changes
              </BrandButton>
              <BrandButton type="submit" form={FORM_ID} variant="primary" size="sm" isLoading={submitting} disabled={!isDirty}>
                Save shipping settings
              </BrandButton>
            </div>
          ) : (
            <p className="mt-4 text-xs text-muted-foreground">You can view these settings. Changing them needs the Update Settings permission.</p>
          )}
        </SurfaceCard>

        <SurfaceCard>
          <CardHeading icon={InfoIcon} title="How it applies" tone="violet" />
          <ul className="mt-3 flex list-disc flex-col gap-1.5 ps-5 text-xs text-muted-foreground">
            <li>Applies to all regions. Pickup orders never pay shipping.</li>
            <li>A saved change applies immediately to checkout and to every new order; no deployment is needed.</li>
            <li>Orders already placed keep the shipping fee they were charged.</li>
            <li>A free-delivery coupon still waives the fee for orders below the threshold.</li>
          </ul>
        </SurfaceCard>
      </form>

      <div className="flex flex-col gap-6">
        <SurfaceCard>
          <CardHeading icon={SlidersHorizontalIcon} title="Current settings" tone="amber" />
          <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Shipping fee</dt>
            <dd className="text-end font-semibold tabular-nums">{formatMoney(settings.shippingFee, currency)}</dd>
            <dt className="text-muted-foreground">Free shipping from</dt>
            <dd className="text-end font-semibold tabular-nums">{formatMoney(settings.freeShippingThreshold, currency)}</dd>
            <dt className="text-muted-foreground">Regions</dt>
            <dd className="text-end">All regions</dd>
          </dl>
          <p className="mt-3 text-[11px] text-muted-foreground">
            {settings.isConfigured && settings.updatedAt
              ? `Last changed ${formatDateTime(settings.updatedAt)}${settings.updatedBy ? ` by ${settings.updatedBy.fullName}` : ""}.`
              : "Initial values; not changed yet."}
          </p>
        </SurfaceCard>

        {draft ? <ShippingExamples fee={draft.shippingFee} threshold={draft.freeShippingThreshold} currency={currency} /> : null}
      </div>
    </div>
  );
}

/** What the values in the form would charge, so an admin can check them before saving. */
function ShippingExamples({ fee, threshold, currency }: { fee: number; threshold: number; currency: string }) {
  const below = Math.max(0, Math.round((threshold - 0.01) * 100) / 100);
  const rows = [
    ...(threshold > 0 ? [{ subtotal: below, shipping: fee }] : []),
    { subtotal: threshold, shipping: 0 },
  ];
  return (
    <SurfaceCard>
      <CardHeading title="Example" description="Delivery orders with these values" />
      <table className="mt-3 w-full text-sm" aria-label="Shipping examples">
        <thead>
          <tr className="text-[11px] uppercase tracking-wide text-muted-foreground">
            <th className="pb-1 text-start font-semibold">Products subtotal</th>
            <th className="pb-1 text-end font-semibold">Shipping</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.subtotal} className="border-t border-border">
              <td className="py-1.5 tabular-nums">{formatMoney(row.subtotal, currency)}</td>
              <td className="py-1.5 text-end font-semibold tabular-nums">
                {row.shipping === 0 ? "Free" : formatMoney(row.shipping, currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SurfaceCard>
  );
}

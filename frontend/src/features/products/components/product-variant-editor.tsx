"use client";

import Link from "next/link";
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";
import {
  CalendarIcon,
  ClockIcon,
  LayersIcon,
  PercentIcon,
  PlusIcon,
  SparklesIcon,
  TagIcon,
  Trash2Icon,
} from "lucide-react";
import { BrandButton } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { StatusBadge } from "@/design-system/components/badges";
import { cn } from "@/lib/utils";
import { MAX_VARIANTS, SIZE_UNITS } from "../schemas/product.schema";
import type { ProductFormValues } from "../types/product.types";
import { calculateDiscountPreview, emptyVariant, toDatetimeLocalValue } from "../utils/product-form";
import { FormField, ToggleSwitch, describedBy, fieldClass } from "@/components/shared/form-fields";
import { Can } from "@/components/shared/can";

export function ProductVariantEditor() {
  const {
    control,
    register,
    formState: { errors },
  } = useFormContext<ProductFormValues>();
  const { fields, append, remove } = useFieldArray({ control, name: "variants", keyName: "fieldKey" });
  const variants = useWatch({ control, name: "variants" });

  const rootError = errors.variants?.root?.message ?? errors.variants?.message;

  return (
    <SurfaceCard>
      <CardHeading
        icon={LayersIcon}
        title="Pricing & variants"
        description="Each size or format is a variant with its own SKU, base price, stock, and optional promotion schedule."
        action={
          <BrandButton
            variant="brandOutline"
            size="sm"
            onClick={() => append(emptyVariant())}
            disabled={fields.length >= MAX_VARIANTS}
            leftIcon={<PlusIcon className="size-3.5" />}
          >
            Add variant
          </BrandButton>
        }
      />

      {rootError ? (
        <p role="alert" className="mt-3 text-[11px] font-medium text-destructive">
          {rootError}
        </p>
      ) : null}

      <ol className="mt-4 flex flex-col gap-4">
        {fields.map((field, index) => {
          const variant = variants?.[index];
          const isExisting = Boolean(field.id);
          const fieldErrors = errors.variants?.[index];
          const prefix = `variant-${index}`;
          const stockHint = isExisting
            ? `On hand: ${field.currentStock ?? 0}. A change is logged as an inventory adjustment.`
            : "Recorded as an initial restock after saving.";

          return (
            <li
              key={field.fieldKey}
              className={cn(
                "rounded-xl border border-border bg-background/40 p-4 transition-all",
                variant && !variant.isActive && "opacity-70"
              )}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-foreground">Variant {index + 1}</span>
                  {isExisting ? null : <StatusBadge variant="admin">New</StatusBadge>}
                  {variant && !variant.isActive ? <StatusBadge variant="archived">Inactive</StatusBadge> : null}
                  {variant?.hasDiscount ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                      <TagIcon className="size-3" />
                      Promo active
                    </span>
                  ) : null}
                </div>
                <BrandButton
                  variant="ghost"
                  size="iconSm"
                  onClick={() => remove(index)}
                  disabled={fields.length <= 1}
                  title={isExisting ? `Archive variant ${index + 1}` : `Remove variant ${index + 1}`}
                >
                  <Trash2Icon className="size-3.5" aria-hidden="true" />
                </BrandButton>
              </div>

              {/* Basic attributes */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <FormField
                  id={`${prefix}-sku`}
                  label="SKU"
                  required
                  error={fieldErrors?.sku?.message}
                  className="sm:col-span-2"
                >
                  <input
                    {...register(`variants.${index}.sku`)}
                    {...describedBy(`${prefix}-sku`, fieldErrors?.sku?.message)}
                    maxLength={64}
                    placeholder="ORE-SERUM-30ML"
                    autoComplete="off"
                    className={cn(fieldClass, "font-mono")}
                  />
                </FormField>

                <FormField id={`${prefix}-size`} label="Size" error={fieldErrors?.sizeValue?.message}>
                  <input
                    {...register(`variants.${index}.sizeValue`)}
                    {...describedBy(`${prefix}-size`, fieldErrors?.sizeValue?.message)}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="30"
                    className={fieldClass}
                  />
                </FormField>

                <FormField id={`${prefix}-unit`} label="Unit">
                  <select {...register(`variants.${index}.sizeUnit`)} id={`${prefix}-unit`} className={fieldClass}>
                    <option value="">—</option>
                    {SIZE_UNITS.map((unit) => (
                      <option key={unit} value={unit}>
                        {unit === "PCS" ? "pcs" : unit.toLowerCase()}
                      </option>
                    ))}
                  </select>
                </FormField>

                <FormField
                  id={`${prefix}-stock`}
                  label="Stock"
                  required
                  error={fieldErrors?.stock?.message}
                  className="sm:col-span-2"
                  hint={stockHint}
                >
                  <input
                    {...register(`variants.${index}.stock`)}
                    {...describedBy(`${prefix}-stock`, fieldErrors?.stock?.message, stockHint)}
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    className={fieldClass}
                  />
                </FormField>

                {/* Primary price input */}
                <FormField
                  id={`${prefix}-price`}
                  label="Base Price (SAR)"
                  required
                  error={fieldErrors?.price?.message}
                  className="sm:col-span-2 lg:col-span-2"
                  hint="Standard selling price before any promotional discount."
                >
                  <div className="relative">
                    <input
                      {...register(`variants.${index}.price`)}
                      {...describedBy(
                        `${prefix}-price`,
                        fieldErrors?.price?.message,
                        "Standard selling price before any promotional discount."
                      )}
                      type="number"
                      inputMode="decimal"
                      min="0.01"
                      step="0.01"
                      placeholder="220.00"
                      className={cn(fieldClass, "pe-12 font-medium")}
                    />
                    <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs font-semibold text-muted-foreground">
                      SAR
                    </span>
                  </div>
                </FormField>

                {/* Discount toggle button card */}
                <div className="flex flex-col justify-end sm:col-span-2 lg:col-span-2">
                  <VariantDiscountToggle index={index} prefix={prefix} />
                </div>

                {isExisting ? (
                  <div className="flex items-center sm:col-span-2 lg:col-span-2">
                    <VariantActiveToggle index={index} prefix={prefix} />
                  </div>
                ) : null}
              </div>

              {/* Promotional Discount Editor Card */}
              {variant?.hasDiscount ? (
                <div className="mt-4 animate-in fade-in-50 duration-200">
                  <VariantDiscountCard index={index} prefix={prefix} />
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>

      <p className="mt-4 text-[11px] text-muted-foreground">
        Removing a saved variant archives it; its order history is kept. Stock for every variant is also managed in{" "}
        <Can permission="inventory.view" fallback="Inventory">
          <Link href="/inventory" className="font-medium text-primary underline-offset-2 hover:underline">
            Inventory
          </Link>
        </Can>
        .
      </p>
    </SurfaceCard>
  );
}

function VariantDiscountToggle({ index, prefix }: { index: number; prefix: string }) {
  const { control, setValue } = useFormContext<ProductFormValues>();
  const hasDiscount = useWatch({ control, name: `variants.${index}.hasDiscount` });

  return (
    <div className="rounded-lg border border-border/80 bg-card/60 p-2.5">
      <ToggleSwitch
        id={`${prefix}-discount-toggle`}
        checked={Boolean(hasDiscount)}
        onChange={(checked) => {
          setValue(`variants.${index}.hasDiscount`, checked, { shouldDirty: true });
          if (checked) {
            setValue(`variants.${index}.discountType`, "PERCENTAGE", { shouldDirty: true });
          }
        }}
        label="Apply discount"
        description="Enable promotional price with optional duration."
      />
    </div>
  );
}

function VariantDiscountCard({ index, prefix }: { index: number; prefix: string }) {
  const {
    control,
    register,
    setValue,
    formState: { errors },
  } = useFormContext<ProductFormValues>();

  const price = useWatch({ control, name: `variants.${index}.price` });
  const discountType = useWatch({ control, name: `variants.${index}.discountType` }) || "PERCENTAGE";
  const discountValue = useWatch({ control, name: `variants.${index}.discountValue` }) || "";
  const startDate = useWatch({ control, name: `variants.${index}.discountStartDate` });
  const endDate = useWatch({ control, name: `variants.${index}.discountEndDate` });

  const fieldErrors = errors.variants?.[index];
  const preview = calculateDiscountPreview(price, discountType, discountValue);

  // Status computation
  const statusInfo = getScheduleStatus(startDate, endDate);

  function applyQuickDuration(hours: number) {
    const start = startDate ? new Date(startDate) : new Date();
    const end = new Date(start.getTime() + hours * 60 * 60 * 1000);
    setValue(`variants.${index}.discountStartDate`, toDatetimeLocalValue(start.toISOString()), { shouldDirty: true });
    setValue(`variants.${index}.discountEndDate`, toDatetimeLocalValue(end.toISOString()), { shouldDirty: true });
  }

  function clearDates() {
    setValue(`variants.${index}.discountStartDate`, "", { shouldDirty: true });
    setValue(`variants.${index}.discountEndDate`, "", { shouldDirty: true });
  }

  return (
    <div className="rounded-xl border border-primary/25 bg-gradient-to-br from-primary/[0.04] to-primary/[0.01] p-4 shadow-2xs">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
        <div className="flex items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <SparklesIcon className="size-4" />
          </div>
          <div>
            <h4 className="text-xs font-semibold text-foreground">Promotional discount settings</h4>
            <p className="text-[11px] text-muted-foreground">
              Define discount rate, mode and duration for this variant.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium border",
              statusInfo.badgeClass
            )}
          >
            <span className={cn("size-1.5 rounded-full", statusInfo.dotClass)} />
            {statusInfo.label}
          </span>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Discount Type Selector */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-foreground">Discount type</label>
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-card p-1">
            <button
              type="button"
              onClick={() => setValue(`variants.${index}.discountType`, "PERCENTAGE", { shouldDirty: true })}
              className={cn(
                "flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition-all",
                discountType === "PERCENTAGE"
                  ? "bg-primary text-primary-foreground shadow-2xs"
                  : "text-muted-foreground hover:bg-muted/50"
              )}
            >
              <PercentIcon className="size-3" />
              Percentage (%)
            </button>
            <button
              type="button"
              onClick={() => setValue(`variants.${index}.discountType`, "FIXED_AMOUNT", { shouldDirty: true })}
              className={cn(
                "flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition-all",
                discountType === "FIXED_AMOUNT"
                  ? "bg-primary text-primary-foreground shadow-2xs"
                  : "text-muted-foreground hover:bg-muted/50"
              )}
            >
              <TagIcon className="size-3" />
              Fixed (SAR)
            </button>
          </div>
        </div>

        {/* Discount Value */}
        <FormField
          id={`${prefix}-discount-value`}
          label={discountType === "PERCENTAGE" ? "Discount percentage (%)" : "Discount amount (SAR)"}
          required
          error={fieldErrors?.discountValue?.message}
        >
          <div className="relative">
            <input
              {...register(`variants.${index}.discountValue`)}
              {...describedBy(`${prefix}-discount-value`, fieldErrors?.discountValue?.message)}
              type="number"
              inputMode="decimal"
              min="0.01"
              max={discountType === "PERCENTAGE" ? "99.99" : undefined}
              step="any"
              placeholder={discountType === "PERCENTAGE" ? "20" : "50.00"}
              className={cn(fieldClass, "pe-10 font-medium")}
            />
            <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs font-semibold text-muted-foreground">
              {discountType === "PERCENTAGE" ? "%" : "SAR"}
            </span>
          </div>
        </FormField>

        {/* Start Date */}
        <FormField
          id={`${prefix}-discount-start`}
          label="Start date & time"
          error={fieldErrors?.discountStartDate?.message}
          hint="Leave empty to start immediately."
        >
          <input
            {...register(`variants.${index}.discountStartDate`)}
            {...describedBy(
              `${prefix}-discount-start`,
              fieldErrors?.discountStartDate?.message,
              "Leave empty to start immediately."
            )}
            type="datetime-local"
            className={cn(fieldClass, "font-sans")}
          />
        </FormField>

        {/* End Date */}
        <FormField
          id={`${prefix}-discount-end`}
          label="End date & time"
          error={fieldErrors?.discountEndDate?.message}
          hint="Leave empty for continuous promotion."
        >
          <input
            {...register(`variants.${index}.discountEndDate`)}
            {...describedBy(
              `${prefix}-discount-end`,
              fieldErrors?.discountEndDate?.message,
              "Leave empty for continuous promotion."
            )}
            type="datetime-local"
            className={cn(fieldClass, "font-sans")}
          />
        </FormField>
      </div>

      {/* Quick Duration Presets */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span className="flex items-center gap-1 text-[11px] font-medium">
          <ClockIcon className="size-3" />
          Quick duration:
        </span>
        <button
          type="button"
          onClick={() => applyQuickDuration(24)}
          className="rounded-md border border-border/80 bg-card px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
        >
          +24 Hours
        </button>
        <button
          type="button"
          onClick={() => applyQuickDuration(72)}
          className="rounded-md border border-border/80 bg-card px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
        >
          +3 Days
        </button>
        <button
          type="button"
          onClick={() => applyQuickDuration(168)}
          className="rounded-md border border-border/80 bg-card px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
        >
          +7 Days
        </button>
        <button
          type="button"
          onClick={() => applyQuickDuration(720)}
          className="rounded-md border border-border/80 bg-card px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
        >
          +30 Days
        </button>
        {startDate || endDate ? (
          <button
            type="button"
            onClick={clearDates}
            className="ms-auto rounded-md px-2 py-0.5 text-[11px] font-medium text-destructive hover:underline"
          >
            Clear schedule
          </button>
        ) : null}
      </div>

      {/* Pricing summary preview card */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-card p-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Original price</span>
            <span className="font-semibold text-muted-foreground line-through tabular-nums">
              {preview ? `${preview.basePrice.toFixed(2)} SAR` : price ? `${Number(price).toFixed(2)} SAR` : "—"}
            </span>
          </div>

          <div className="text-muted-foreground">−</div>

          <div>
            <span className="block text-[10px] uppercase tracking-wider text-muted-foreground">Discount saving</span>
            <span className="font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
              {preview
                ? `−${preview.discountAmount.toFixed(2)} SAR (${preview.percentageSaved}%)`
                : "—"}
            </span>
          </div>

          <div className="text-muted-foreground">=</div>

          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wider text-primary">Customer selling price</span>
            <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {preview ? `${preview.finalPrice.toFixed(2)} SAR` : "—"}
            </span>
          </div>
        </div>

        {preview ? (
          <div className="rounded-md bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
            Customer saves {preview.discountAmount.toFixed(2)} SAR
          </div>
        ) : (
          <span className="text-[11px] text-muted-foreground">
            Enter valid price and discount to preview
          </span>
        )}
      </div>
    </div>
  );
}

function getScheduleStatus(startDateStr?: string, endDateStr?: string): {
  label: string;
  badgeClass: string;
  dotClass: string;
} {
  const now = Date.now();
  const start = startDateStr ? new Date(startDateStr).getTime() : null;
  const end = endDateStr ? new Date(endDateStr).getTime() : null;

  if (start && start > now) {
    return {
      label: "Scheduled",
      badgeClass: "bg-amber-500/10 text-amber-700 border-amber-300 dark:text-amber-300 dark:border-amber-800",
      dotClass: "bg-amber-500",
    };
  }
  if (end && end < now) {
    return {
      label: "Expired",
      badgeClass: "bg-rose-500/10 text-rose-700 border-rose-300 dark:text-rose-300 dark:border-rose-800",
      dotClass: "bg-rose-500",
    };
  }
  if (start || end) {
    return {
      label: "Active period",
      badgeClass: "bg-emerald-500/10 text-emerald-700 border-emerald-300 dark:text-emerald-300 dark:border-emerald-800",
      dotClass: "bg-emerald-500",
    };
  }
  return {
    label: "Active (no expiry)",
    badgeClass: "bg-emerald-500/10 text-emerald-700 border-emerald-300 dark:text-emerald-300 dark:border-emerald-800",
    dotClass: "bg-emerald-500",
  };
}

function VariantActiveToggle({ index, prefix }: { index: number; prefix: string }) {
  const { control, setValue } = useFormContext<ProductFormValues>();
  const isActive = useWatch({ control, name: `variants.${index}.isActive` });

  return (
    <div className="w-full rounded-lg border border-border/80 bg-card/60 p-2.5">
      <ToggleSwitch
        id={`${prefix}-active`}
        checked={isActive}
        onChange={(checked) => setValue(`variants.${index}.isActive`, checked, { shouldDirty: true })}
        label="Available for sale"
        description="Inactive variants are hidden from the storefront."
      />
    </div>
  );
}

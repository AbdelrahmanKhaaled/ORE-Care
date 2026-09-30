"use client";

import Link from "next/link";
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { LayersIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { BrandButton } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { StatusBadge } from "@/design-system/components/badges";
import { cn } from "@/lib/utils";
import { MAX_VARIANTS, SIZE_UNITS } from "../schemas/product.schema";
import type { ProductFormValues } from "../types/product.types";
import { emptyVariant } from "../utils/product-form";
import { FormField, ToggleSwitch, describedBy, fieldClass } from "@/components/shared/form-fields";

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
        description="Each size or format is a variant with its own SKU, price and stock."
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
                "rounded-xl border border-border bg-background/40 p-4",
                variant && !variant.isActive && "opacity-70"
              )}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-foreground">Variant {index + 1}</span>
                  {isExisting ? null : <StatusBadge variant="admin">New</StatusBadge>}
                  {variant && !variant.isActive ? <StatusBadge variant="archived">Inactive</StatusBadge> : null}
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

                <FormField
                  id={`${prefix}-price`}
                  label="Price (EGP)"
                  required
                  error={fieldErrors?.price?.message}
                  className="sm:col-span-1 lg:col-span-2"
                >
                  <input
                    {...register(`variants.${index}.price`)}
                    {...describedBy(`${prefix}-price`, fieldErrors?.price?.message)}
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="0.01"
                    placeholder="220.00"
                    className={fieldClass}
                  />
                </FormField>

                <FormField
                  id={`${prefix}-compare`}
                  label="Compare-at price"
                  error={fieldErrors?.compareAtPrice?.message}
                  className="sm:col-span-1 lg:col-span-2"
                  hint="Optional original price shown struck through."
                >
                  <input
                    {...register(`variants.${index}.compareAtPrice`)}
                    {...describedBy(
                      `${prefix}-compare`,
                      fieldErrors?.compareAtPrice?.message,
                      "Optional original price shown struck through."
                    )}
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="0.01"
                    placeholder="Optional"
                    className={fieldClass}
                  />
                </FormField>

                {isExisting ? (
                  <div className="flex items-center sm:col-span-2">
                    <VariantActiveToggle index={index} prefix={prefix} />
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      <p className="mt-4 text-[11px] text-muted-foreground">
        Removing a saved variant archives it; its order history is kept. Stock for every variant is also managed in{" "}
        <Link href="/inventory" className="font-medium text-primary underline-offset-2 hover:underline">
          Inventory
        </Link>
        .
      </p>
    </SurfaceCard>
  );
}

function VariantActiveToggle({ index, prefix }: { index: number; prefix: string }) {
  const { control, setValue } = useFormContext<ProductFormValues>();
  const isActive = useWatch({ control, name: `variants.${index}.isActive` });

  return (
    <div className="w-full">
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

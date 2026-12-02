"use client";

import * as React from "react";
import { useForm, useWatch, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { PencilLineIcon, XIcon } from "lucide-react";
import { BrandButton } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { ChipMultiSelect, FormField, ToggleSwitch, describedBy, fieldClass } from "@/components/shared/form-fields";
import { isApiError } from "@/types/api-error";
import type { ProductDetail } from "@/types/admin";
import { MAX_TAGS, productEnrichmentSchema } from "../schemas/product-enrichment.schema";
import type { ProductEnrichmentValues } from "../types/product.types";
import { useSkinOptions } from "../hooks/use-products";
import { useUpdateProductEnrichment } from "../hooks/use-update-product";
import { addTags, productToEnrichmentValues } from "../utils/product-form";

const FIELDS = new Set<string>(Object.keys(productEnrichmentSchema.shape));

const SKIN_GROUPS = [
  { kind: "skinTypes", name: "skinTypeIds", label: "Skin types" },
  { kind: "skinConcerns", name: "skinConcernIds", label: "Skin concerns" },
  { kind: "beautyGoals", name: "beautyGoalIds", label: "Beauty goals" },
] as const;

/** Edits the local enrichment only; every ERP-owned field stays read-only. */
export function ProductEnrichmentForm({ product }: { product: ProductDetail }) {
  const form = useForm<ProductEnrichmentValues>({
    resolver: zodResolver(productEnrichmentSchema),
    defaultValues: productToEnrichmentValues(product),
    mode: "onTouched",
  });
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    reset,
    control,
    formState: { errors, isDirty },
  } = form;
  const mutation = useUpdateProductEnrichment();
  const isFeatured = useWatch({ control, name: "isFeatured" });
  const tags = useWatch({ control, name: "tags" });
  const skinValues = useWatch({ control, name: ["skinTypeIds", "skinConcernIds", "beautyGoalIds"] });
  const [tagInput, setTagInput] = React.useState("");

  function commitTags() {
    if (!tagInput.trim()) return;
    const next = addTags(tags, tagInput).slice(0, MAX_TAGS);
    setValue("tags", next, { shouldDirty: true, shouldValidate: true });
    setTagInput("");
  }

  function onSubmit(values: ProductEnrichmentValues) {
    mutation.mutate(
      { id: product.id, values },
      {
        onSuccess: (updated) => reset(productToEnrichmentValues(updated)),
        onError: (error) => {
          if (!isApiError(error)) return;
          for (const issue of error.errors) {
            const root = issue.path.split(".")[0];
            if (FIELDS.has(root)) setError(root as FieldPath<ProductEnrichmentValues>, { type: "server", message: issue.message });
          }
        },
      }
    );
  }

  return (
    <SurfaceCard>
      <CardHeading icon={PencilLineIcon} title="Local details" description="Storefront content added in ORÈ CARE; never overwritten by the sync." />
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="mt-4 flex flex-col gap-5" aria-label="Local product details">
        <ToggleSwitch
          id="product-featured"
          checked={isFeatured}
          onChange={(checked) => setValue("isFeatured", checked, { shouldDirty: true })}
          label="Featured product"
          description="Highlighted on the storefront home page."
        />

        <FormField id="product-key-ingredient" label="Key ingredient" error={errors.keyIngredient?.message}>
          <input
            {...register("keyIngredient")}
            {...describedBy("product-key-ingredient", errors.keyIngredient?.message)}
            maxLength={100}
            placeholder="e.g. Niacinamide 10%"
            className={fieldClass}
          />
        </FormField>
        <FormField id="product-how-to-use" label="How to use" error={errors.howToUse?.message}>
          <textarea
            {...register("howToUse")}
            {...describedBy("product-how-to-use", errors.howToUse?.message)}
            rows={3}
            className={fieldClass}
          />
        </FormField>
        <FormField id="product-ingredients" label="Ingredients" error={errors.ingredients?.message}>
          <textarea
            {...register("ingredients")}
            {...describedBy("product-ingredients", errors.ingredients?.message)}
            rows={3}
            placeholder="Full INCI list"
            className={fieldClass}
          />
        </FormField>

        <FormField
          id="product-tags"
          label="Tags"
          error={errors.tags?.message ?? errors.tags?.root?.message}
          hint={`Press Enter or comma to add. Up to ${MAX_TAGS} tags.`}
        >
          <input
            {...describedBy("product-tags", errors.tags?.message, "hint")}
            value={tagInput}
            onChange={(event) => setTagInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === ",") {
                event.preventDefault();
                commitTags();
              }
            }}
            onBlur={commitTags}
            maxLength={200}
            placeholder="e.g. vegan, fragrance-free"
            disabled={tags.length >= MAX_TAGS}
            className={fieldClass}
          />
          {tags.length > 0 ? (
            <ul className="mt-1 flex flex-wrap gap-1.5" aria-label="Selected tags">
              {tags.map((tag) => (
                <li key={tag}>
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary">
                    {tag}
                    <button
                      type="button"
                      aria-label={`Remove tag ${tag}`}
                      onClick={() =>
                        setValue(
                          "tags",
                          tags.filter((item) => item !== tag),
                          { shouldDirty: true, shouldValidate: true }
                        )
                      }
                      className="rounded-full hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <XIcon className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </FormField>

        {SKIN_GROUPS.map((group, index) => (
          <SkinGroup
            key={group.kind}
            {...group}
            value={skinValues[index]}
            error={errors[group.name]?.message}
            onChange={(next) => setValue(group.name, next, { shouldDirty: true, shouldValidate: true })}
          />
        ))}

        <div className="flex items-center justify-end gap-2 border-t border-border/60 pt-4">
          <BrandButton
            type="button"
            variant="outline"
            size="sm"
            disabled={!isDirty || mutation.isPending}
            onClick={() => {
              reset(productToEnrichmentValues(product));
              setTagInput("");
            }}
          >
            Discard
          </BrandButton>
          <BrandButton type="submit" variant="primary" size="sm" isLoading={mutation.isPending} disabled={!isDirty}>
            Save changes
          </BrandButton>
        </div>
      </form>
    </SurfaceCard>
  );
}

function SkinGroup({
  kind,
  label,
  value,
  error,
  onChange,
}: (typeof SKIN_GROUPS)[number] & { value: string[]; error?: string; onChange: (next: string[]) => void }) {
  const query = useSkinOptions(kind);
  return (
    <ChipMultiSelect
      label={label}
      options={query.data ?? []}
      value={value}
      onChange={onChange}
      isLoading={query.isPending}
      error={error ?? (query.isError ? `Could not load ${label.toLowerCase()}` : undefined)}
    />
  );
}

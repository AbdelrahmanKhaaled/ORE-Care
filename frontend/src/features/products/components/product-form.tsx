"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormProvider, useForm, useFormContext, useWatch, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { FileTextIcon, FolderTreeIcon, InfoIcon, RocketIcon, SparklesIcon } from "lucide-react";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { useBrands } from "@/features/brands/hooks/use-brands";
import { useCategories } from "@/features/categories/hooks/use-categories";
import { isApiError } from "@/types/api-error";
import type { ProductDetail } from "@/types/admin";
import { cn } from "@/lib/utils";
import { productFormSchema } from "../schemas/product.schema";
import type { ProductFormMode, ProductFormValues } from "../types/product.types";
import { useCreateProduct } from "../hooks/use-create-product";
import { useUpdateProduct } from "../hooks/use-update-product";
import { useSkinOptions } from "../hooks/use-products";
import { emptyProductForm, productToFormValues } from "../utils/product-form";
import { slugify } from "@/lib/slug";
import { ChipMultiSelect, FormField, ToggleSwitch, describedBy, fieldClass } from "@/components/shared/form-fields";
import { ProductVariantEditor } from "./product-variant-editor";
import { ProductImageUploader } from "./product-image-uploader";

const FORM_ID = "product-form";
const SHORT_DESCRIPTION_HINT = "Shown on product cards. Up to 500 characters.";

const TOP_LEVEL_FIELDS = new Set<string>(Object.keys(emptyProductForm()));

interface ProductFormProps {
  mode: ProductFormMode;
  product?: ProductDetail;
}

export function ProductForm({ mode, product }: ProductFormProps) {
  const router = useRouter();
  const isEdit = mode === "edit";

  const form = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: product ? productToFormValues(product) : emptyProductForm(),
    mode: "onTouched",
  });
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    setFocus,
    formState: { errors, isDirty },
  } = form;

  const createMutation = useCreateProduct();
  const updateMutation = useUpdateProduct();
  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  const [slugEdited, setSlugEdited] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const slugHint = isEdit
    ? "Follows the name as you type. Changing the slug changes the product URL."
    : "Generated from the name. Leave empty to let the server create it.";
  const nameField = register("name", {
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      if (!slugEdited) setValue("slug", slugify(event.target.value), { shouldDirty: true, shouldValidate: true });
    },
  });

  function applyServerErrors(error: unknown) {
    if (!isApiError(error)) return;
    for (const issue of error.errors) {
      const root = issue.path.split(".")[0];
      if (TOP_LEVEL_FIELDS.has(root)) {
        setError(issue.path as FieldPath<ProductFormValues>, { type: "server", message: issue.message });
      }
    }
    if (error.status === 409) {
      if (/slug/i.test(error.message) && !/sku/i.test(error.message)) {
        setError("slug", { type: "server", message: "This slug is already used by another product" });
        setFocus("slug");
      } else {
        setError("variants", { type: "server", message: error.message });
      }
    }
  }

  function onSubmit(values: ProductFormValues) {
    if (isEdit && product) {
      updateMutation.mutate(
        { id: product.id, values },
        { onSuccess: () => router.push("/products"), onError: applyServerErrors },
      );
      return;
    }
    createMutation.mutate(values, {
      onSuccess: () => router.push("/products"),
      onError: applyServerErrors,
    });
  }

  return (
    <FormProvider {...form}>
      <form id={FORM_ID} noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6">
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col gap-6">
            <SurfaceCard>
              <CardHeading icon={InfoIcon} title="Basic information" description="Name, URL and customer-facing copy." />
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <FormField id="product-name" label="Product name" required error={errors.name?.message} className="sm:col-span-2">
                  <input
                    {...nameField}
                    {...describedBy("product-name", errors.name?.message)}
                    maxLength={200}
                    placeholder="e.g. Cellular Renewal Niacinamide Serum"
                    className={fieldClass}
                  />
                </FormField>

                <FormField
                  id="product-slug"
                  label="Slug"
                  error={errors.slug?.message}
                  hint={slugHint}
                  className="sm:col-span-2"
                >
                  <input
                    {...register("slug", { onChange: () => setSlugEdited(true) })}
                    {...describedBy("product-slug", errors.slug?.message, slugHint)}
                    maxLength={220}
                    placeholder="cellular-renewal-niacinamide-serum"
                    autoComplete="off"
                    className={cn(fieldClass, "font-mono")}
                  />
                </FormField>

                <FormField
                  id="product-short-description"
                  label="Short description"
                  error={errors.shortDescription?.message}
                  hint={SHORT_DESCRIPTION_HINT}
                  className="sm:col-span-2"
                >
                  <textarea
                    {...register("shortDescription")}
                    {...describedBy("product-short-description", errors.shortDescription?.message, SHORT_DESCRIPTION_HINT)}
                    rows={2}
                    maxLength={500}
                    placeholder="Key benefits in one or two sentences"
                    className={fieldClass}
                  />
                </FormField>

                <FormField
                  id="product-description"
                  label="Description"
                  error={errors.description?.message}
                  className="sm:col-span-2"
                >
                  <textarea
                    {...register("description")}
                    {...describedBy("product-description", errors.description?.message)}
                    rows={5}
                    placeholder="Full product description"
                    className={fieldClass}
                  />
                </FormField>
              </div>
            </SurfaceCard>

            <ProductVariantEditor />
            <ProductImageUploader onBusyChange={setUploading} />

            <SurfaceCard>
              <CardHeading icon={FileTextIcon} title="Product details" description="Optional usage and formulation information." />
              <div className="mt-4 grid gap-4">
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
              </div>
            </SurfaceCard>
          </div>

          <div className="flex min-w-0 flex-col gap-6">
            <PublishingCard mode={mode} product={product} />
            <OrganizationCard />
            <SkinTargetingCard />
          </div>
        </div>

        <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/95 px-4 py-3 shadow-lg backdrop-blur-md">
          <p className="text-[11px] text-muted-foreground">
            {uploading
              ? "Wait for the images to finish uploading."
              : Object.keys(errors).length > 0
              ? "Fix the highlighted fields to continue."
              : isEdit && !isDirty
                ? "No unsaved changes."
                : "Fields marked * are required."}
          </p>
          <div className="flex items-center gap-2">
            <Link href="/products" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Cancel
            </Link>
            <BrandButton
              type="submit"
              form={FORM_ID}
              variant="primary"
              size="sm"
              isLoading={isSubmitting}
              disabled={uploading || (isEdit && !isDirty)}
            >
              {isEdit ? "Save changes" : "Create product"}
            </BrandButton>
          </div>
        </div>
      </form>
    </FormProvider>
  );
}

function PublishingCard({ mode, product }: { mode: ProductFormMode; product?: ProductDetail }) {
  const {
    control,
    register,
    setValue,
    formState: { errors },
  } = useFormContext<ProductFormValues>();
  const isFeatured = useWatch({ control, name: "isFeatured" });
  const brandsQuery = useBrands({ isActive: true, limit: 100 });

  const brands = React.useMemo(() => {
    const items = brandsQuery.data?.items ?? [];
    if (product && !items.some((brand) => brand.id === product.brand.id)) {
      return [{ id: product.brand.id, name: product.brand.name }, ...items];
    }
    return items;
  }, [brandsQuery.data, product]);

  return (
    <SurfaceCard>
      <CardHeading icon={RocketIcon} title="Publishing" description="Visibility and brand." />
      <div className="mt-4 flex flex-col gap-4">
        <FormField id="product-status" label="Status" required>
          <select {...register("status")} id="product-status" className={fieldClass}>
            <option value="DRAFT">Draft (hidden from customers)</option>
            <option value="ACTIVE">Active (published)</option>
            {mode === "edit" ? <option value="ARCHIVED">Archived</option> : null}
          </select>
        </FormField>

        <FormField
          id="product-brand"
          label="Brand"
          required
          error={errors.brandId?.message}
          hint={!brandsQuery.isPending && brands.length === 0 ? "Create a brand first from Catalog → Brands." : undefined}
        >
          <select
            {...register("brandId")}
            {...describedBy("product-brand", errors.brandId?.message)}
            disabled={brandsQuery.isPending}
            className={fieldClass}
          >
            <option value="">{brandsQuery.isPending ? "Loading brands…" : "Select a brand"}</option>
            {brands.map((brand) => (
              <option key={brand.id} value={brand.id}>
                {brand.name}
              </option>
            ))}
          </select>
        </FormField>

        <ToggleSwitch
          id="product-featured"
          checked={isFeatured}
          onChange={(checked) => setValue("isFeatured", checked, { shouldDirty: true })}
          label="Featured product"
          description="Highlighted on the storefront home page."
        />
      </div>
    </SurfaceCard>
  );
}

function OrganizationCard() {
  const {
    control,
    setValue,
    formState: { errors },
  } = useFormContext<ProductFormValues>();
  const categoryIds = useWatch({ control, name: "categoryIds" });
  const categoriesQuery = useCategories({ isActive: true, limit: 100 });

  return (
    <SurfaceCard>
      <CardHeading icon={FolderTreeIcon} title="Organization" description="Where the product appears in the catalog." tone="violet" />
      <div className="mt-4">
        <ChipMultiSelect
          label="Categories"
          options={categoriesQuery.data?.items ?? []}
          value={categoryIds}
          onChange={(next) => setValue("categoryIds", next, { shouldDirty: true, shouldValidate: true })}
          isLoading={categoriesQuery.isPending}
          error={errors.categoryIds?.message}
          emptyText="No active categories. Create one from Catalog → Categories."
        />
      </div>
    </SurfaceCard>
  );
}

const SKIN_GROUPS = [
  { kind: "skinTypes", name: "skinTypeIds", label: "Skin types" },
  { kind: "skinConcerns", name: "skinConcernIds", label: "Skin concerns" },
  { kind: "beautyGoals", name: "beautyGoalIds", label: "Beauty goals" },
] as const;

function SkinTargetingCard() {
  return (
    <SurfaceCard>
      <CardHeading icon={SparklesIcon} title="Skin targeting" description="Used to recommend the product to matching customers." />
      <div className="mt-4 flex flex-col gap-5">
        {SKIN_GROUPS.map((group) => (
          <SkinGroup key={group.kind} {...group} />
        ))}
      </div>
    </SurfaceCard>
  );
}

function SkinGroup({ kind, name, label }: (typeof SKIN_GROUPS)[number]) {
  const {
    control,
    setValue,
    formState: { errors },
  } = useFormContext<ProductFormValues>();
  const value = useWatch({ control, name });
  const query = useSkinOptions(kind);

  return (
    <ChipMultiSelect
      label={label}
      options={query.data ?? []}
      value={value}
      onChange={(next) => setValue(name, next, { shouldDirty: true, shouldValidate: true })}
      isLoading={query.isPending}
      error={errors[name]?.message ?? (query.isError ? `Could not load ${label.toLowerCase()}` : undefined)}
    />
  );
}
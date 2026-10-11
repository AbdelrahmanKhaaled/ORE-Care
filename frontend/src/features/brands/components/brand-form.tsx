"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { EyeIcon, ImageIcon, InfoIcon } from "lucide-react";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { FormField, ToggleSwitch, describedBy, fieldClass } from "@/components/shared/form-fields";
import { ImagePreview } from "@/components/shared/image-url-field";
import { ImageUploadField } from "@/components/shared/image-upload-field";
import { applyApiFieldErrors, conflictField } from "@/lib/form-errors";
import { slugify } from "@/lib/slug";
import { cn } from "@/lib/utils";
import type { BrandItem } from "@/types/admin";
import { BRAND_SLUG_MAX, brandFormSchema } from "../schemas/brand.schema";
import type { BrandFormValues } from "../types/brand.types";
import { useCreateBrand, useUpdateBrand } from "../hooks/use-brand-mutations";
import { brandToFormValues, emptyBrandForm } from "../utils/brand-form";

const FORM_ID = "brand-form";
const FIELDS = Object.keys(emptyBrandForm());

export function BrandForm({ brand }: { brand?: BrandItem }) {
  const router = useRouter();
  const isEdit = Boolean(brand);

  const {
    control,
    register,
    handleSubmit,
    setValue,
    setError,
    setFocus,
    formState: { errors, isDirty },
  } = useForm<BrandFormValues>({
    resolver: zodResolver(brandFormSchema),
    defaultValues: brand ? brandToFormValues(brand) : emptyBrandForm(),
    mode: "onTouched",
  });

  const createMutation = useCreateBrand();
  const updateMutation = useUpdateBrand();
  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  const [slugEdited, setSlugEdited] = React.useState(false);
  const [activeUploads, setActiveUploads] = React.useState(0);
  const trackUpload = React.useCallback((busy: boolean) => setActiveUploads((count) => count + (busy ? 1 : -1)), []);
  const uploading = activeUploads > 0;
  const slugHint = isEdit
    ? "Follows the name as you type. Changing the slug changes the brand URL."
    : "Generated from the name. Leave empty to let the server create it.";

  const nameField = register("name", {
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      if (!slugEdited) {
        setValue("slug", slugify(event.target.value, BRAND_SLUG_MAX), { shouldDirty: true, shouldValidate: true });
      }
    },
  });

  const [name, tagline, logoUrl, bannerUrl, isActive] = useWatch({
    control,
    name: ["name", "tagline", "logoUrl", "bannerUrl", "isActive"],
  });

  function handleServerError(error: unknown) {
    applyApiFieldErrors(error, setError, FIELDS);
    const field = conflictField(error, ["name or slug", "slug", "name"]);
    if (field === "slug") {
      setError("slug", { type: "server", message: "This slug is already used by another brand" });
      setFocus("slug");
    } else if (field) {
      setError("name", {
        type: "server",
        message: field === "name" ? "A brand with this name already exists" : "A brand with this name or slug already exists",
      });
      setFocus("name");
    }
  }

  function onSubmit(values: BrandFormValues) {
    const onSuccess = () => router.push("/brands");
    if (brand) {
      updateMutation.mutate({ id: brand.id, values }, { onSuccess, onError: handleServerError });
    } else {
      createMutation.mutate(values, { onSuccess, onError: handleServerError });
    }
  }

  return (
    <form id={FORM_ID} noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-6">
          <SurfaceCard>
            <CardHeading icon={InfoIcon} title="Brand details" description="Name, URL and brand story." />
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <FormField id="brand-name" label="Name" required error={errors.name?.message}>
                <input
                  {...nameField}
                  {...describedBy("brand-name", errors.name?.message)}
                  maxLength={100}
                  placeholder="e.g. ORÈ Labs"
                  className={fieldClass}
                />
              </FormField>

              <FormField id="brand-slug" label="Slug" error={errors.slug?.message} hint={slugHint}>
                <input
                  {...register("slug", { onChange: () => setSlugEdited(true) })}
                  {...describedBy("brand-slug", errors.slug?.message, slugHint)}
                  maxLength={BRAND_SLUG_MAX}
                  placeholder="ore-labs"
                  autoComplete="off"
                  className={cn(fieldClass, "font-mono")}
                />
              </FormField>

              <FormField id="brand-tagline" label="Tagline" error={errors.tagline?.message} className="sm:col-span-2">
                <input
                  {...register("tagline")}
                  {...describedBy("brand-tagline", errors.tagline?.message)}
                  maxLength={255}
                  placeholder="e.g. Clinical skincare, gently made"
                  className={fieldClass}
                />
              </FormField>

              <FormField
                id="brand-description"
                label="Description"
                error={errors.description?.message}
                className="sm:col-span-2"
              >
                <textarea
                  {...register("description")}
                  {...describedBy("brand-description", errors.description?.message)}
                  rows={5}
                  maxLength={5000}
                  placeholder="The brand story shown on the brand page"
                  className={fieldClass}
                />
              </FormField>
            </div>
          </SurfaceCard>

          <SurfaceCard>
            <CardHeading icon={ImageIcon} title="Logo & banner" description="Brand imagery for the storefront." tone="violet" />
            <div className="mt-4 flex flex-col gap-5">
              <ImageUploadField
                id="brand-logo"
                label="Logo"
                hint="A square logo with a transparent background works best."
                error={errors.logoUrl?.message}
                value={logoUrl}
                onChange={(url) => setValue("logoUrl", url, { shouldDirty: true, shouldValidate: true })}
                onBusyChange={trackUpload}
                previewClassName="size-24 bg-white dark:bg-card"
                fit="contain"
              />
              <ImageUploadField
                id="brand-banner"
                label="Banner"
                hint="Wide images (about 3:1) work best."
                error={errors.bannerUrl?.message}
                value={bannerUrl}
                onChange={(url) => setValue("bannerUrl", url, { shouldDirty: true, shouldValidate: true })}
                onBusyChange={trackUpload}
                previewClassName="h-24 w-40"
              />
            </div>
          </SurfaceCard>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <SurfaceCard>
            <CardHeading icon={EyeIcon} title="Visibility" description="Storefront status and ordering." />
            <div className="mt-4 flex flex-col gap-4">
              <ToggleSwitch
                id="brand-active"
                checked={isActive}
                onChange={(checked) => setValue("isActive", checked, { shouldDirty: true })}
                label={isActive ? "Active" : "Inactive"}
                description="Inactive brands are hidden from customers and new products."
              />
              <FormField
                id="brand-sort"
                label="Display order"
                error={errors.sortOrder?.message}
                hint="Lower numbers appear first in brand listings."
              >
                <input
                  {...register("sortOrder")}
                  {...describedBy("brand-sort", errors.sortOrder?.message, "hint")}
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  className={fieldClass}
                />
              </FormField>
            </div>
          </SurfaceCard>

          <SurfaceCard className="overflow-hidden p-0 sm:p-0">
            <div className="relative h-24 bg-gradient-to-r from-[#E4DFFB] via-[#F4F2FE] to-[#DCD6F7] dark:from-[#1e1b3a] dark:to-[#2a2450]">
              <ImagePreview src={bannerUrl} alt="Banner preview" className="absolute inset-0 size-full rounded-none border-0 bg-transparent" />
            </div>
            <div className="flex items-center gap-3 px-5 pb-5">
              <ImagePreview
                src={logoUrl}
                alt="Logo preview"
                fit="contain"
                className="-mt-7 size-14 rounded-xl border-2 border-card bg-white shadow-sm dark:bg-card"
              />
              <div className="min-w-0 pt-2">
                <p className="truncate font-serif text-sm font-semibold text-foreground">{name || "Brand name"}</p>
                <p className="truncate text-[11px] italic text-muted-foreground">{tagline || "Tagline"}</p>
              </div>
            </div>
            <p className="border-t border-border px-5 py-2.5 text-[11px] text-muted-foreground">Storefront preview</p>
          </SurfaceCard>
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
          <Link href="/brands" className={buttonVariants({ variant: "outline", size: "sm" })}>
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
            {isEdit ? "Save changes" : "Create brand"}
          </BrandButton>
        </div>
      </div>
    </form>
  );
}

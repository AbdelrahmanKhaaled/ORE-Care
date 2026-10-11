"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { EyeIcon, FolderTreeIcon, ImageIcon, InfoIcon } from "lucide-react";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { FormField, ToggleSwitch, describedBy, fieldClass } from "@/components/shared/form-fields";
import { ImageUploadField } from "@/components/shared/image-upload-field";
import { applyApiFieldErrors, conflictField } from "@/lib/form-errors";
import { slugify } from "@/lib/slug";
import { cn } from "@/lib/utils";
import type { CategoryItem } from "@/types/admin";
import { CATEGORY_SLUG_MAX, categoryFormSchema, validateCategoryParent } from "../schemas/category.schema";
import type { CategoryFormValues } from "../types/category.types";
import { useAllCategories } from "../hooks/use-categories";
import { useCreateCategory, useUpdateCategory } from "../hooks/use-category-mutations";
import {
  buildCategoryTree,
  categoryToFormValues,
  emptyCategoryForm,
  getSelfAndDescendantIds,
} from "../utils/category-tree";

const FORM_ID = "category-form";
const FIELDS = Object.keys(emptyCategoryForm());
const DESCRIPTION_HINT = "Shown on the category page. Up to 500 characters.";

export function CategoryForm({ category }: { category?: CategoryItem }) {
  const router = useRouter();
  const isEdit = Boolean(category);
  const allCategories = useAllCategories();

  const invalidParentIds = React.useMemo(
    () => (category ? getSelfAndDescendantIds(allCategories.data ?? [], category.id) : new Set<string>()),
    [allCategories.data, category]
  );
  const form = useForm<CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: category ? categoryToFormValues(category) : emptyCategoryForm(),
    mode: "onTouched",
  });
  const {
    control,
    register,
    handleSubmit,
    setValue,
    setError,
    setFocus,
    formState: { errors, isDirty },
  } = form;

  const createMutation = useCreateCategory();
  const updateMutation = useUpdateCategory();
  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  const [slugEdited, setSlugEdited] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const slugHint = isEdit
    ? "Follows the name as you type. Changing the slug changes the category URL."
    : "Generated from the name. Leave empty to let the server create it.";

  const nameField = register("name", {
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      if (!slugEdited) {
        setValue("slug", slugify(event.target.value, CATEGORY_SLUG_MAX), { shouldDirty: true, shouldValidate: true });
      }
    },
  });

  const imageUrl = useWatch({ control, name: "imageUrl" });
  const isActive = useWatch({ control, name: "isActive" });
  const parentId = useWatch({ control, name: "parentId" });

  const treeOptions = React.useMemo(() => buildCategoryTree(allCategories.data ?? []), [allCategories.data]);
  const selectedParent = treeOptions.find((option) => option.category.id === parentId)?.category;

  function handleServerError(error: unknown) {
    applyApiFieldErrors(error, setError, FIELDS);
    const field = conflictField(error, ["slug or name", "slug", "name"]);
    if (field === "slug") {
      setError("slug", { type: "server", message: "This slug is already used by another category" });
      setFocus("slug");
    } else if (field) {
      setError("name", { type: "server", message: "A category with this name or slug already exists under this parent" });
      setFocus("name");
    }
  }

  function onSubmit(values: CategoryFormValues) {
    const hierarchy = validateCategoryParent(values.parentId, invalidParentIds);
    if (hierarchy) {
      setError("parentId", { type: "validate", message: hierarchy });
      return;
    }
    const onSuccess = () => router.push("/categories");
    if (category) {
      updateMutation.mutate({ id: category.id, values }, { onSuccess, onError: handleServerError });
    } else {
      createMutation.mutate(values, { onSuccess, onError: handleServerError });
    }
  }

  return (
    <FormProvider {...form}>
      <form id={FORM_ID} noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6">
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col gap-6">
            <SurfaceCard>
              <CardHeading icon={InfoIcon} title="Category details" description="Name, URL and description." />
              <div className="mt-4 grid gap-4">
                <FormField id="category-name" label="Name" required error={errors.name?.message}>
                  <input
                    {...nameField}
                    {...describedBy("category-name", errors.name?.message)}
                    maxLength={100}
                    placeholder="e.g. Serums"
                    className={fieldClass}
                  />
                </FormField>

                <FormField id="category-slug" label="Slug" error={errors.slug?.message} hint={slugHint}>
                  <input
                    {...register("slug", { onChange: () => setSlugEdited(true) })}
                    {...describedBy("category-slug", errors.slug?.message, slugHint)}
                    maxLength={CATEGORY_SLUG_MAX}
                    placeholder="serums"
                    autoComplete="off"
                    className={cn(fieldClass, "font-mono")}
                  />
                </FormField>

                <FormField
                  id="category-description"
                  label="Description"
                  error={errors.description?.message}
                  hint={DESCRIPTION_HINT}
                >
                  <textarea
                    {...register("description")}
                    {...describedBy("category-description", errors.description?.message, DESCRIPTION_HINT)}
                    rows={4}
                    maxLength={500}
                    placeholder="What customers will find in this category"
                    className={fieldClass}
                  />
                </FormField>
              </div>
            </SurfaceCard>

            <SurfaceCard>
              <CardHeading icon={ImageIcon} title="Image" description="Cover image shown in category navigation." tone="violet" />
              <div className="mt-4">
                <ImageUploadField
                  id="category-image"
                  label="Image"
                  error={errors.imageUrl?.message}
                  value={imageUrl}
                  onChange={(url) => setValue("imageUrl", url, { shouldDirty: true, shouldValidate: true })}
                  onBusyChange={setUploading}
                  previewClassName="size-24"
                />
              </div>
            </SurfaceCard>
          </div>

          <div className="flex min-w-0 flex-col gap-6">
            <SurfaceCard>
              <CardHeading icon={FolderTreeIcon} title="Hierarchy" description="Nest this category under another one." />
              <div className="mt-4 flex flex-col gap-4">
                <FormField
                  id="category-parent"
                  label="Parent category"
                  error={errors.parentId?.message ?? (allCategories.isError ? "Could not load categories" : undefined)}
                  hint={
                    isEdit
                      ? "This category and its sub-categories cannot be selected."
                      : "Leave as top level for a main navigation category."
                  }
                >
                  <select
                    {...describedBy("category-parent", errors.parentId?.message, "hint")}
                    value={parentId}
                    onChange={(e) => setValue("parentId", e.target.value, { shouldDirty: true, shouldValidate: true })}
                    disabled={allCategories.isPending}
                    className={fieldClass}
                  >
                    <option value="">{allCategories.isPending ? "Loading categories…" : "— Top level —"}</option>
                    {treeOptions.map(({ category: option, depth }) => {
                      const invalid = invalidParentIds.has(option.id);
                      return (
                        <option key={option.id} value={option.id} disabled={invalid}>
                          {`${"\u00A0\u00A0\u00A0".repeat(depth)}${depth > 0 ? "└ " : ""}${option.name}${
                            option.isActive ? "" : " (hidden)"
                          }${invalid && option.id === category?.id ? " (this category)" : ""}`}
                        </option>
                      );
                    })}
                  </select>
                </FormField>
                {selectedParent && !selectedParent.isActive ? (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                    The selected parent is hidden, so this category will not appear in storefront navigation until the
                    parent is active.
                  </p>
                ) : null}
              </div>
            </SurfaceCard>

            <SurfaceCard>
              <CardHeading icon={EyeIcon} title="Visibility" description="Storefront status and ordering." tone="violet" />
              <div className="mt-4 flex flex-col gap-4">
                <ToggleSwitch
                  id="category-active"
                  checked={isActive}
                  onChange={(checked) => setValue("isActive", checked, { shouldDirty: true })}
                  label={isActive ? "Active" : "Hidden"}
                  description="Hidden categories are not shown to customers."
                />
                <FormField
                  id="category-sort"
                  label="Display order"
                  error={errors.sortOrder?.message}
                  hint="Lower numbers appear first among sibling categories."
                >
                  <input
                    {...register("sortOrder")}
                    {...describedBy("category-sort", errors.sortOrder?.message, "hint")}
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    className={fieldClass}
                  />
                </FormField>
              </div>
            </SurfaceCard>
          </div>
        </div>

        <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/95 px-4 py-3 shadow-lg backdrop-blur-md">
          <p className="text-[11px] text-muted-foreground">
            {uploading
              ? "Wait for the image to finish uploading."
              : Object.keys(errors).length > 0
              ? "Fix the highlighted fields to continue."
              : isEdit && !isDirty
                ? "No unsaved changes."
                : "Fields marked * are required."}
          </p>
          <div className="flex items-center gap-2">
            <Link href="/categories" className={buttonVariants({ variant: "outline", size: "sm" })}>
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
              {isEdit ? "Save changes" : "Create category"}
            </BrandButton>
          </div>
        </div>
      </form>
    </FormProvider>
  );
}

"use client";

import * as React from "react";
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { ArrowDownIcon, ArrowUpIcon, ImageIcon, ImagePlusIcon, StarIcon, Trash2Icon } from "lucide-react";
import { BrandButton } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { StatusBadge } from "@/design-system/components/badges";
import { cn } from "@/lib/utils";
import { MAX_IMAGES, imageUrlSchema } from "../schemas/product.schema";
import type { ProductFormValues } from "../types/product.types";
import { describedBy, fieldClass } from "@/components/shared/form-fields";
import { ProductThumbnail } from "./product-thumbnail";

/**
 * The backend stores image URLs and has no upload endpoint, so images are added by link.
 * Array order is the display order; the backend uses the first primary (or the first image) as the cover.
 */
export function ProductImageUploader() {
  const {
    control,
    register,
    setValue,
    getValues,
    formState: { errors },
  } = useFormContext<ProductFormValues>();
  const { fields, append, remove, move } = useFieldArray({ control, name: "images" });
  const images = useWatch({ control, name: "images" });

  const [draftUrl, setDraftUrl] = React.useState("");
  const [draftError, setDraftError] = React.useState<string | null>(null);

  const isFull = fields.length >= MAX_IMAGES;
  const listError = errors.images?.root?.message ?? errors.images?.message;

  function handleAdd() {
    const parsed = imageUrlSchema.safeParse(draftUrl);
    if (!parsed.success) {
      setDraftError(parsed.error.issues[0]?.message ?? "Invalid image URL");
      return;
    }
    if (getValues("images").some((image) => image.url === parsed.data)) {
      setDraftError("This image is already added");
      return;
    }
    append({ url: parsed.data, altText: "", isPrimary: fields.length === 0 });
    setDraftUrl("");
    setDraftError(null);
  }

  function makePrimary(index: number) {
    getValues("images").forEach((_, i) => {
      setValue(`images.${i}.isPrimary`, i === index, { shouldDirty: true, shouldValidate: true });
    });
  }

  function handleRemove(index: number) {
    const wasPrimary = getValues(`images.${index}.isPrimary`);
    remove(index);
    if (wasPrimary && getValues("images").length > 0) {
      setValue("images.0.isPrimary", true, { shouldDirty: true });
    }
  }

  return (
    <SurfaceCard>
      <CardHeading
        icon={ImageIcon}
        title="Images"
        description={`Add up to ${MAX_IMAGES} image links. Use the arrows to set the display order.`}
        tone="violet"
      />

      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <label htmlFor="product-image-url" className="sr-only">
            Image URL
          </label>
          <input
            {...describedBy("product-image-url", draftError ?? undefined)}
            type="url"
            inputMode="url"
            value={draftUrl}
            disabled={isFull}
            onChange={(e) => {
              setDraftUrl(e.target.value);
              if (draftError) setDraftError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAdd();
              }
            }}
            placeholder={isFull ? "Image limit reached" : "https://cdn.example.com/product.jpg"}
            className={fieldClass}
          />
          {draftError ? (
            <p id="product-image-url-error" role="alert" className="mt-1 text-[11px] font-medium text-destructive">
              {draftError}
            </p>
          ) : null}
        </div>
        <BrandButton
          variant="violetOutline"
          size="sm"
          onClick={handleAdd}
          disabled={isFull || draftUrl.trim() === ""}
          leftIcon={<ImagePlusIcon className="size-3.5" />}
        >
          Add image
        </BrandButton>
      </div>

      {listError ? (
        <p role="alert" className="mt-2 text-[11px] font-medium text-destructive">
          {listError}
        </p>
      ) : null}

      {fields.length === 0 ? (
        <div className="mt-4 flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-muted/30 px-4 py-8 text-center">
          <ImageIcon className="size-6 text-muted-foreground" aria-hidden="true" />
          <p className="text-xs font-medium text-foreground">No images yet</p>
          <p className="text-[11px] text-muted-foreground">The first image you add becomes the cover.</p>
        </div>
      ) : (
        <ol className="mt-4 flex flex-col gap-2">
          {fields.map((field, index) => {
            const image = images?.[index];
            const urlError = errors.images?.[index]?.url?.message;
            const altError = errors.images?.[index]?.altText?.message;
            const altId = `product-image-${index}-alt`;

            return (
              <li
                key={field.id}
                className={cn(
                  "flex flex-col gap-3 rounded-xl border bg-background/40 p-3 sm:flex-row sm:items-center",
                  image?.isPrimary ? "border-primary/40" : "border-border"
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <ProductThumbnail src={image?.url ?? field.url} alt={image?.altText || `Image ${index + 1}`} className="size-16" />
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold text-muted-foreground">#{index + 1}</span>
                      {image?.isPrimary ? <StatusBadge variant="superAdmin">Cover</StatusBadge> : null}
                      <span className="min-w-0 truncate text-[11px] text-muted-foreground" title={field.url}>
                        {field.url}
                      </span>
                    </div>
                    <label htmlFor={altId} className="sr-only">
                      Alt text for image {index + 1}
                    </label>
                    <input
                      {...register(`images.${index}.altText`)}
                      {...describedBy(altId, altError)}
                      maxLength={255}
                      placeholder="Alt text (describes the image for screen readers)"
                      className={fieldClass}
                    />
                    {urlError || altError ? (
                      <p id={`${altId}-error`} role="alert" className="text-[11px] font-medium text-destructive">
                        {urlError ?? altError}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-center">
                  <BrandButton
                    variant={image?.isPrimary ? "violet" : "outline"}
                    size="iconSm"
                    onClick={() => makePrimary(index)}
                    disabled={image?.isPrimary}
                    title={image?.isPrimary ? "Cover image" : `Set image ${index + 1} as cover`}
                  >
                    <StarIcon className="size-3.5" aria-hidden="true" />
                  </BrandButton>
                  <BrandButton
                    variant="outline"
                    size="iconSm"
                    onClick={() => move(index, index - 1)}
                    disabled={index === 0}
                    title={`Move image ${index + 1} up`}
                  >
                    <ArrowUpIcon className="size-3.5" aria-hidden="true" />
                  </BrandButton>
                  <BrandButton
                    variant="outline"
                    size="iconSm"
                    onClick={() => move(index, index + 1)}
                    disabled={index === fields.length - 1}
                    title={`Move image ${index + 1} down`}
                  >
                    <ArrowDownIcon className="size-3.5" aria-hidden="true" />
                  </BrandButton>
                  <BrandButton
                    variant="dangerOutline"
                    size="iconSm"
                    onClick={() => handleRemove(index)}
                    title={`Remove image ${index + 1}`}
                  >
                    <Trash2Icon className="size-3.5" aria-hidden="true" />
                  </BrandButton>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </SurfaceCard>
  );
}

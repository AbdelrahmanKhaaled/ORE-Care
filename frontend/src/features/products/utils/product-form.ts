import type {
  CreateProductInput,
  ProductImageInput,
  ProductVariantInput,
  ProductVariantUpsertInput,
  UpdateProductInput,
} from "@/services/api/products.api";
import { adjustStock } from "@/services/api/inventory.api";
import type { ProductDetail } from "@/types/admin";
import type { ProductFormValues, ProductVariantFormValues, StockSyncResult } from "../types/product.types";

export function emptyVariant(): ProductVariantFormValues {
  return { sku: "", sizeValue: "", sizeUnit: "", price: "", compareAtPrice: "", stock: "0", isActive: true };
}

export function emptyProductForm(): ProductFormValues {
  return {
    name: "",
    slug: "",
    brandId: "",
    status: "DRAFT",
    isFeatured: false,
    shortDescription: "",
    description: "",
    keyIngredient: "",
    howToUse: "",
    ingredients: "",
    categoryIds: [],
    skinTypeIds: [],
    skinConcernIds: [],
    beautyGoalIds: [],
    variants: [emptyVariant()],
    images: [],
  };
}

export function productToFormValues(product: ProductDetail): ProductFormValues {
  const images = [...product.images].sort((a, b) => a.sortOrder - b.sortOrder);
  return {
    name: product.name,
    slug: product.slug,
    brandId: product.brand.id,
    status: product.status,
    isFeatured: product.isFeatured,
    shortDescription: product.shortDescription ?? "",
    description: product.description ?? "",
    keyIngredient: product.keyIngredient ?? "",
    howToUse: product.howToUse ?? "",
    ingredients: product.ingredients ?? "",
    categoryIds: product.categories.map((c) => c.id),
    skinTypeIds: product.skinTypes.map((s) => s.id),
    skinConcernIds: product.skinConcerns.map((s) => s.id),
    beautyGoalIds: product.beautyGoals.map((g) => g.id),
    variants: product.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      sizeValue: v.sizeValue !== null ? String(v.sizeValue) : "",
      sizeUnit: v.sizeUnit ?? "",
      price: String(v.price),
      compareAtPrice: v.compareAtPrice !== null ? String(v.compareAtPrice) : "",
      stock: String(v.quantityOnHand),
      currentStock: v.quantityOnHand,
      isActive: v.isActive,
    })),
    images: images.map((image) => ({ url: image.url, altText: image.altText ?? "", isPrimary: image.isPrimary })),
  };
}

const orNull = (value: string) => (value.trim() === "" ? null : value.trim());

function toVariantInput(variant: ProductVariantFormValues): ProductVariantInput {
  return {
    sku: variant.sku.trim(),
    sizeValue: variant.sizeValue ? Number(variant.sizeValue) : null,
    sizeUnit: variant.sizeUnit || null,
    price: Number(variant.price),
    compareAtPrice: variant.compareAtPrice ? Number(variant.compareAtPrice) : null,
    isActive: variant.isActive,
  };
}

function toImageInputs(values: ProductFormValues): ProductImageInput[] {
  return values.images.map((image) => ({
    url: image.url.trim(),
    altText: orNull(image.altText),
    isPrimary: image.isPrimary,
  }));
}

function sharedFields(values: ProductFormValues) {
  return {
    name: values.name.trim(),
    ...(values.slug.trim() ? { slug: values.slug.trim() } : {}),
    brandId: values.brandId,
    status: values.status,
    isFeatured: values.isFeatured,
    shortDescription: orNull(values.shortDescription),
    description: orNull(values.description),
    keyIngredient: orNull(values.keyIngredient),
    howToUse: orNull(values.howToUse),
    ingredients: orNull(values.ingredients),
    categoryIds: values.categoryIds,
    skinTypeIds: values.skinTypeIds,
    skinConcernIds: values.skinConcernIds,
    beautyGoalIds: values.beautyGoalIds,
    images: toImageInputs(values),
  };
}

export function toCreatePayload(values: ProductFormValues): CreateProductInput {
  return {
    ...sharedFields(values),
    variants: values.variants.map(toVariantInput),
  };
}

export function toUpdatePayload(values: ProductFormValues): UpdateProductInput {
  return {
    ...sharedFields(values),
    variants: values.variants.map(
      (variant): ProductVariantUpsertInput => ({
        ...(variant.id ? { id: variant.id } : {}),
        ...toVariantInput(variant),
      }),
    ),
  };
}

/**
 * Applies form stock values through the inventory endpoint after the product is saved:
 * new variants get a RESTOCK for their initial quantity, existing ones an ADJUSTMENT to the
 * entered quantity. Existing variants whose stock field was not edited are skipped so sales
 * recorded while the form was open are not overwritten.
 * Saved variants are matched by id, or by SKU for variants the save just created.
 */
export async function syncVariantStock(
  variants: ProductVariantFormValues[],
  saved: ProductDetail,
): Promise<StockSyncResult> {
  const bySku = new Map(saved.variants.map((v) => [v.sku.toLowerCase(), v]));
  const jobs: Array<{ sku: string; run: () => Promise<unknown> }> = [];

  for (const variant of variants) {
    if (variant.id && Number(variant.stock) === variant.currentStock) continue;
    const target = variant.id
      ? saved.variants.find((v) => v.id === variant.id)
      : bySku.get(variant.sku.trim().toLowerCase());
    if (!target) continue;

    const desired = Number(variant.stock);
    const delta = desired - target.quantityOnHand;
    if (delta === 0) continue;

    const isInitial = !variant.id;
    jobs.push({
      sku: target.sku,
      run: () =>
        adjustStock(target.id, {
          quantity: delta,
          movementType: isInitial && delta > 0 ? "RESTOCK" : "ADJUSTMENT",
          note: isInitial ? "Initial stock from product editor" : "Stock updated from product editor",
        }),
    });
  }

  const results = await Promise.allSettled(jobs.map((job) => job.run()));
  return { failed: results.flatMap((result, i) => (result.status === "rejected" ? [jobs[i].sku] : [])) };
}

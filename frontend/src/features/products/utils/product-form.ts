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

export function toDatetimeLocalValue(dateString?: string | null): string {
  if (!dateString) return "";
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export function calculateDiscountPreview(
  basePriceStr: string,
  discountType: "PERCENTAGE" | "FIXED_AMOUNT",
  discountValueStr: string,
) {
  const base = Number(basePriceStr);
  const val = Number(discountValueStr);
  if (!Number.isFinite(base) || base <= 0) return null;
  if (!Number.isFinite(val) || val <= 0) return null;

  let discountAmount = 0;
  if (discountType === "PERCENTAGE") {
    if (val >= 100) return null;
    discountAmount = Math.round(((base * val) / 100) * 100) / 100;
  } else {
    if (val >= base) return null;
    discountAmount = val;
  }

  const finalPrice = Math.max(0.01, Math.round((base - discountAmount) * 100) / 100);
  const percentageSaved = Math.round((discountAmount / base) * 100);

  return {
    basePrice: base,
    discountAmount,
    finalPrice,
    percentageSaved,
  };
}

export function emptyVariant(): ProductVariantFormValues {
  return {
    sku: "",
    sizeValue: "",
    sizeUnit: "",
    price: "",
    compareAtPrice: "",
    hasDiscount: false,
    discountType: "PERCENTAGE",
    discountValue: "",
    discountStartDate: "",
    discountEndDate: "",
    stock: "0",
    isActive: true,
  };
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
    variants: product.variants.map((v) => {
      const hasDiscount = v.compareAtPrice !== null && v.compareAtPrice > 0;
      let discountValue = "";
      if (hasDiscount) {
        if (v.discountValue != null) {
          discountValue = String(v.discountValue);
        } else if (v.compareAtPrice && v.price) {
          discountValue = String(Math.round(((v.compareAtPrice - v.price) / v.compareAtPrice) * 100));
        }
      }

      return {
        id: v.id,
        sku: v.sku,
        sizeValue: v.sizeValue !== null ? String(v.sizeValue) : "",
        sizeUnit: v.sizeUnit ?? "",
        // If there's a compareAtPrice, the original price before discount is compareAtPrice
        price: hasDiscount ? String(v.compareAtPrice) : String(v.price),
        compareAtPrice: v.compareAtPrice !== null ? String(v.compareAtPrice) : "",
        hasDiscount,
        discountType: (v.discountType as "PERCENTAGE" | "FIXED_AMOUNT") || "PERCENTAGE",
        discountValue,
        discountStartDate: toDatetimeLocalValue(v.discountStartDate),
        discountEndDate: toDatetimeLocalValue(v.discountEndDate),
        stock: String(v.quantityOnHand),
        currentStock: v.quantityOnHand,
        isActive: v.isActive,
      };
    }),
    images: images.map((image) => ({ url: image.url, altText: image.altText ?? "", isPrimary: image.isPrimary })),
  };
}

const orNull = (value: string) => (value.trim() === "" ? null : value.trim());

function toVariantInput(variant: ProductVariantFormValues): ProductVariantInput {
  if (variant.hasDiscount && variant.discountValue) {
    const basePrice = Number(variant.price);
    const discVal = Number(variant.discountValue);
    let discountAmount = 0;
    if (variant.discountType === "PERCENTAGE") {
      discountAmount = Math.round(((basePrice * discVal) / 100) * 100) / 100;
    } else {
      discountAmount = discVal;
    }
    const finalPrice = Math.max(0.01, Math.round((basePrice - discountAmount) * 100) / 100);

    return {
      sku: variant.sku.trim(),
      sizeValue: variant.sizeValue ? Number(variant.sizeValue) : null,
      sizeUnit: variant.sizeUnit || null,
      price: finalPrice,
      compareAtPrice: basePrice,
      discountType: variant.discountType,
      discountValue: discVal,
      discountStartDate: variant.discountStartDate ? new Date(variant.discountStartDate).toISOString() : null,
      discountEndDate: variant.discountEndDate ? new Date(variant.discountEndDate).toISOString() : null,
      isActive: variant.isActive,
    };
  }

  return {
    sku: variant.sku.trim(),
    sizeValue: variant.sizeValue ? Number(variant.sizeValue) : null,
    sizeUnit: variant.sizeUnit || null,
    price: Number(variant.price),
    compareAtPrice: null,
    discountType: null,
    discountValue: null,
    discountStartDate: null,
    discountEndDate: null,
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

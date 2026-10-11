import { z } from "zod";
import { imageUrlSchema } from "@/lib/image-url";
import { SLUG_PATTERN } from "@/lib/slug";

export { imageUrlSchema };

export const SKU_PATTERN = /^[A-Za-z0-9._-]+$/;
export const SIZE_UNITS = ["ML", "G", "OZ", "PCS"] as const;
export const MAX_IMAGES = 10;
export const MAX_VARIANTS = 50;
export const MAX_STOCK = 1_000_000;

const isPositiveNumber = (value: string) => value !== "" && Number.isFinite(Number(value)) && Number(value) > 0;
const hasAtMostTwoDecimals = (value: string) => /^\d+(\.\d{1,2})?$/.test(value);

const moneyField = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .refine(isPositiveNumber, `${label} must be greater than 0`)
    .refine(hasAtMostTwoDecimals, `${label} can have at most 2 decimals`);

export const DISCOUNT_TYPES = ["PERCENTAGE", "FIXED_AMOUNT"] as const;
export type VariantDiscountType = (typeof DISCOUNT_TYPES)[number];

export const variantFormSchema = z
  .object({
    id: z.string().optional(),
    sku: z
      .string()
      .trim()
      .min(1, "SKU is required")
      .max(64, "SKU cannot exceed 64 characters")
      .regex(SKU_PATTERN, "Use letters, numbers, dots, underscores or hyphens"),
    sizeValue: z
      .string()
      .trim()
      .refine((v) => v === "" || isPositiveNumber(v), "Size must be greater than 0"),
    sizeUnit: z.enum(["", ...SIZE_UNITS]),
    price: moneyField("Price"),
    compareAtPrice: z.string().optional(),
    hasDiscount: z.boolean(),
    discountType: z.enum(DISCOUNT_TYPES),
    discountValue: z.string().trim(),
    discountStartDate: z.string().trim(),
    discountEndDate: z.string().trim(),
    stock: z
      .string()
      .trim()
      .refine((v) => /^\d+$/.test(v), "Stock must be a whole number of 0 or more")
      .refine((v) => Number(v) <= MAX_STOCK, `Stock cannot exceed ${MAX_STOCK.toLocaleString()}`),
    /** Stock on hand when the form was loaded; used to compute the inventory adjustment on save. */
    currentStock: z.number().optional(),
    isActive: z.boolean(),
  })
  .superRefine((variant, ctx) => {
    if (variant.hasDiscount) {
      if (!variant.discountValue || !isPositiveNumber(variant.discountValue)) {
        ctx.addIssue({ code: "custom", path: ["discountValue"], message: "Discount value is required" });
      } else if (!hasAtMostTwoDecimals(variant.discountValue)) {
        ctx.addIssue({ code: "custom", path: ["discountValue"], message: "At most 2 decimals allowed" });
      } else {
        const val = Number(variant.discountValue);
        if (variant.discountType === "PERCENTAGE") {
          if (val <= 0 || val >= 100) {
            ctx.addIssue({ code: "custom", path: ["discountValue"], message: "Percentage must be between 1% and 99%" });
          }
        } else if (variant.discountType === "FIXED_AMOUNT") {
          if (isPositiveNumber(variant.price) && val >= Number(variant.price)) {
            ctx.addIssue({ code: "custom", path: ["discountValue"], message: "Discount must be less than base price" });
          }
        }
      }

      if (variant.discountStartDate && variant.discountEndDate) {
        const start = new Date(variant.discountStartDate).getTime();
        const end = new Date(variant.discountEndDate).getTime();
        if (!Number.isNaN(start) && !Number.isNaN(end) && end < start) {
          ctx.addIssue({ code: "custom", path: ["discountEndDate"], message: "End date must be after start date" });
        }
      }
    }
  });

export const imageFormSchema = z.object({
  url: imageUrlSchema,
  altText: z.string().trim().max(255, "Alt text cannot exceed 255 characters"),
  isPrimary: z.boolean(),
});

const idList = (label: string) => z.array(z.string()).max(20, `Select no more than 20 ${label}`);

export const productFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters")
      .max(200, "Name cannot exceed 200 characters"),
    slug: z
      .string()
      .trim()
      .max(220, "Slug cannot exceed 220 characters")
      .refine((v) => v === "" || SLUG_PATTERN.test(v), "Use lowercase letters, numbers and single hyphens"),
    brandId: z.string().min(1, "Select a brand"),
    status: z.enum(["ACTIVE", "DRAFT", "ARCHIVED"]),
    isFeatured: z.boolean(),
    shortDescription: z.string().trim().max(500, "Short description cannot exceed 500 characters"),
    description: z.string().trim().max(20_000, "Description cannot exceed 20,000 characters"),
    keyIngredient: z.string().trim().max(100, "Key ingredient cannot exceed 100 characters"),
    howToUse: z.string().trim().max(20_000, "How to use cannot exceed 20,000 characters"),
    ingredients: z.string().trim().max(20_000, "Ingredients cannot exceed 20,000 characters"),
    categoryIds: idList("categories"),
    skinTypeIds: idList("skin types"),
    skinConcernIds: idList("skin concerns"),
    beautyGoalIds: idList("beauty goals"),
    variants: z
      .array(variantFormSchema)
      .min(1, "Add at least one variant")
      .max(MAX_VARIANTS, `No more than ${MAX_VARIANTS} variants are allowed`),
    images: z.array(imageFormSchema).max(MAX_IMAGES, `No more than ${MAX_IMAGES} images are allowed`),
  })
  .superRefine((values, ctx) => {
    const seen = new Map<string, number>();
    values.variants.forEach((variant, index) => {
      const key = variant.sku.trim().toLowerCase();
      if (!key) return;
      if (seen.has(key)) {
        ctx.addIssue({ code: "custom", path: ["variants", index, "sku"], message: "SKU is already used by another variant" });
      } else {
        seen.set(key, index);
      }
    });

    if (values.images.filter((image) => image.isPrimary).length > 1) {
      ctx.addIssue({ code: "custom", path: ["images"], message: "Only one image can be primary" });
    }
  });

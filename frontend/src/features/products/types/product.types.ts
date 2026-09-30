import type { z } from "zod";
import type { imageFormSchema, productFormSchema, variantFormSchema } from "../schemas/product.schema";
import type { ProductStatus } from "@/types/admin";

export type ProductFormValues = z.infer<typeof productFormSchema>;
export type ProductVariantFormValues = z.infer<typeof variantFormSchema>;
export type ProductImageFormValues = z.infer<typeof imageFormSchema>;

export type ProductFormMode = "create" | "edit";

export interface ProductFilterValues {
  search: string;
  status: ProductStatus | "";
  brandId: string;
  categoryId: string;
}

/** Inventory work queued after a product save, because product endpoints do not accept stock. */
export interface StockSyncResult {
  failed: string[];
}

import type { z } from "zod";
import type { productEnrichmentSchema } from "../schemas/product-enrichment.schema";
import type { ProductStatus } from "@/types/admin";

export type ProductEnrichmentValues = z.infer<typeof productEnrichmentSchema>;

export interface ProductFilterValues {
  search: string;
  status: ProductStatus | "";
  brandId: string;
  categoryId: string;
}

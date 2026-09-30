import type { z } from "zod";
import type { brandFormSchema } from "../schemas/brand.schema";

export type BrandFormValues = z.infer<typeof brandFormSchema>;

export type BrandStatusFilter = "" | "active" | "inactive";

export interface BrandFilterValues {
  search: string;
  status: BrandStatusFilter;
}

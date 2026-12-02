import { z } from "zod";

export const INVENTORY_SEARCH_MAX = 100;

export const inventoryFiltersSchema = z.object({
  search: z.string().trim().max(INVENTORY_SEARCH_MAX, `Search cannot exceed ${INVENTORY_SEARCH_MAX} characters`),
  stock: z.enum(["all", "low", "out"]),
});

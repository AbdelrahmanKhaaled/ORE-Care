import { z } from "zod";

export const INVENTORY_SEARCH_MAX = 100;
export const STOCK_NOTE_MAX = 255;
/** Mirrors the backend per-operation cap. */
export const MAX_STOCK_CHANGE = 1_000_000;

const WHOLE_NUMBER = /^\d+$/;

export const inventoryFiltersSchema = z.object({
  search: z.string().trim().max(INVENTORY_SEARCH_MAX, `Search cannot exceed ${INVENTORY_SEARCH_MAX} characters`),
  stock: z.enum(["all", "low", "out"]),
});

/** Built per variant because the allowed range depends on the units currently on hand. */
export function createStockAdjustmentSchema(quantityOnHand: number) {
  return z
    .object({
      mode: z.enum(["increase", "decrease", "set"]),
      movementType: z.enum(["RESTOCK", "RETURN", "ADJUSTMENT"]),
      quantity: z.string().trim().min(1, "Quantity is required"),
      note: z.string().trim().max(STOCK_NOTE_MAX, `Note cannot exceed ${STOCK_NOTE_MAX} characters`),
    })
    .superRefine((values, ctx) => {
      const issue = (message: string) => ctx.addIssue({ code: "custom", path: ["quantity"], message });

      if (!WHOLE_NUMBER.test(values.quantity)) {
        issue("Quantity must be a whole number");
        return;
      }
      const quantity = Number(values.quantity);

      if (values.mode === "set") {
        if (quantity === quantityOnHand) issue(`Stock is already ${quantityOnHand} units`);
        else if (Math.abs(quantity - quantityOnHand) > MAX_STOCK_CHANGE) {
          issue(`A single change cannot exceed ${MAX_STOCK_CHANGE.toLocaleString()} units`);
        }
        return;
      }

      if (quantity < 1) issue("Quantity must be a positive number");
      else if (quantity > MAX_STOCK_CHANGE) issue(`Quantity cannot exceed ${MAX_STOCK_CHANGE.toLocaleString()} units`);
      else if (values.mode === "decrease" && quantity > quantityOnHand) {
        issue(
          quantityOnHand === 0
            ? "There are no units on hand to remove"
            : `Only ${quantityOnHand.toLocaleString()} units are on hand`
        );
      }
    })
    .refine((values) => values.mode !== "increase" || values.movementType !== "ADJUSTMENT", {
      path: ["movementType"],
      message: "Choose Restock or Customer return",
    });
}

export type StockAdjustmentSchema = ReturnType<typeof createStockAdjustmentSchema>;

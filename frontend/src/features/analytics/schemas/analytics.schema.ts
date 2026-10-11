import { z } from "zod";

export const TOP_N_OPTIONS = [5, 10, 20, 50] as const;

export const RANGE_PRESETS = ["7d", "30d", "90d", "12m", "all", "custom"] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid date");

/** `today` is the UTC calendar date the range may not go past. */
export function analyticsFiltersSchema(today: string) {
  return z
    .object({
      preset: z.enum(RANGE_PRESETS),
      from: z.union([isoDate, z.literal("")]),
      to: z.union([isoDate, z.literal("")]),
      top: z.literal(TOP_N_OPTIONS, { message: "Choose how many items to rank" }),
    })
    .superRefine((value, ctx) => {
      if (value.preset === "all") return;
      if (!value.from || !value.to) {
        ctx.addIssue({ code: "custom", path: [value.from ? "to" : "from"], message: "Choose both a start and an end date" });
        return;
      }
      if (value.from > value.to) {
        ctx.addIssue({ code: "custom", path: ["from"], message: "The start date must be on or before the end date" });
      }
      if (value.to > today) {
        ctx.addIssue({ code: "custom", path: ["to"], message: "The end date can't be in the future" });
      }
    });
}

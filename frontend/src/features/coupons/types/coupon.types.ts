import type { z } from "zod";
import type { couponFormSchema, redemptionFiltersSchema } from "../schemas/coupon.schema";

export type {
  CouponDetail,
  CouponDiscountType,
  CouponItem,
  CouponRedemptionItem,
  CouponStatus,
} from "@/types/admin";

/** Every field is kept as typed text; `toCouponPayload` converts it for the API. */
export type CouponFormValues = z.infer<typeof couponFormSchema>;

export interface CouponFilterValues {
  search: string;
  type: "" | "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_DELIVERY";
  status: "" | "ACTIVE" | "SCHEDULED" | "EXPIRED" | "EXHAUSTED" | "INACTIVE";
}

export type RedemptionFilterValues = z.infer<typeof redemptionFiltersSchema>;

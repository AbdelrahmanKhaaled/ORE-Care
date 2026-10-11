import { get, patch, post } from "./client";
import type {
  CouponDetail,
  CouponDiscountType,
  CouponItem,
  CouponPayload,
  CouponRedemptionItem,
  CouponStatus,
  PaginatedResult,
} from "@/types/admin";

export interface CouponListQuery {
  page?: number;
  limit?: number;
  /** Part of the code. */
  search?: string;
  type?: CouponDiscountType;
  status?: CouponStatus;
}

export interface CouponRedemptionListQuery {
  page?: number;
  limit?: number;
  /** Coupon code, order number, customer name or phone. */
  search?: string;
  couponId?: string;
  /** ISO timestamps, inclusive. */
  from?: string;
  to?: string;
}

export async function getCoupons(query?: CouponListQuery): Promise<PaginatedResult<CouponItem>> {
  return get<PaginatedResult<CouponItem>>("/admin/coupons", query as Record<string, unknown>);
}

export async function getCoupon(id: string): Promise<CouponDetail> {
  return get<CouponDetail>(`/admin/coupons/${id}`);
}

export async function createCoupon(payload: CouponPayload): Promise<CouponDetail> {
  return post<CouponDetail>("/admin/coupons", payload);
}

export async function updateCoupon(id: string, payload: CouponPayload): Promise<CouponDetail> {
  return patch<CouponDetail>(`/admin/coupons/${id}`, payload);
}

export async function setCouponActive(id: string, isActive: boolean): Promise<CouponDetail> {
  return patch<CouponDetail>(`/admin/coupons/${id}/status`, { isActive });
}

/** Coupons are only redeemed by customers at checkout; there is no manual assignment endpoint. */
export async function getCouponRedemptions(query?: CouponRedemptionListQuery): Promise<PaginatedResult<CouponRedemptionItem>> {
  return get<PaginatedResult<CouponRedemptionItem>>("/admin/coupons/redemptions", query as Record<string, unknown>);
}

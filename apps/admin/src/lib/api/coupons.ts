import type { Coupon, CouponType, CouponUsage } from "@/types/api";
import { apiFetch, qs, type Paginated } from "./client";

export interface CouponInput {
  code?: string; name: string; type: CouponType; value: number; minimumOrderAmount?: number; maximumDiscountAmount?: number;
  usageLimit?: number; perCustomerLimit?: number; startsAt?: string; endsAt?: string; isActive?: boolean;
}
export const listCoupons = (q: { page?: number; limit?: number; search?: string; isActive?: boolean } = {}) => apiFetch<Paginated<Coupon>>(`/admin/coupons${qs({ ...q })}`);
export const createCoupon = (i: CouponInput) => apiFetch<Coupon>("/admin/coupons", { method: "POST", body: i });
export const updateCoupon = (id: string, i: Partial<Omit<CouponInput, "code">>) => apiFetch<Coupon>(`/admin/coupons/${id}`, { method: "PATCH", body: i });
export const deleteCoupon = (id: string) => apiFetch<unknown>(`/admin/coupons/${id}`, { method: "DELETE" });
export const getCouponUsage = (id: string, q: { page?: number; limit?: number } = {}) => apiFetch<Paginated<CouponUsage>>(`/admin/coupons/${id}/usage${qs({ ...q })}`);

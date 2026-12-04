import { apiFetch } from "./client";

export const validateCoupon = (code: string, orderAmount: number, productIds?: string[]) =>
  apiFetch<{ valid: boolean; discountAmount: number; message: string; freeShipping: boolean }>("/coupons/validate", { cache: "no-store", method: "POST", body: { code, orderAmount, productIds } });

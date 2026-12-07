import type { CartSummary } from "@/types/api";
import { apiFetch } from "./client";

const NS = { cache: "no-store" as const };

export const getCart = () => apiFetch<CartSummary>("/cart", NS);
export const addItem = (variantId: string, quantity: number) => apiFetch<CartSummary>("/cart/items", { ...NS, method: "POST", body: { variantId, quantity } });
export const updateItem = (itemId: string, quantity: number) => apiFetch<CartSummary>(`/cart/items/${encodeURIComponent(itemId)}`, { ...NS, method: "PATCH", body: { quantity } });
export const removeItem = (itemId: string) => apiFetch<CartSummary>(`/cart/items/${encodeURIComponent(itemId)}`, { ...NS, method: "DELETE" });
export const addBundle = (bundleId: string, quantity: number) => apiFetch<CartSummary>("/cart/bundles", { ...NS, method: "POST", body: { bundleId, quantity } });
export const updateBundle = (lineId: string, quantity: number) => apiFetch<CartSummary>(`/cart/bundles/${encodeURIComponent(lineId)}`, { ...NS, method: "PATCH", body: { quantity } });
export const removeBundle = (lineId: string) => apiFetch<CartSummary>(`/cart/bundles/${encodeURIComponent(lineId)}`, { ...NS, method: "DELETE" });
export const clearCart = () => apiFetch<CartSummary>("/cart", { ...NS, method: "DELETE" });
export const applyCoupon = (code: string) => apiFetch<CartSummary>("/cart/apply-coupon", { ...NS, method: "POST", body: { code } });
export const removeCoupon = () => apiFetch<CartSummary>("/cart/coupon", { ...NS, method: "DELETE" });
export const mergeCart = (guestToken: string) => apiFetch<CartSummary>("/cart/merge", { ...NS, method: "POST", body: { guestToken } });

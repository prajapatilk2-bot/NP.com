import { apiFetch, qs, type Paginated } from "./client";

export type PromoStatus = "active" | "upcoming" | "ended" | "inactive";
export type DiscountType = "PERCENTAGE" | "FIXED_AMOUNT";
export type StackingMode = "EXCLUSIVE" | "CUMULATIVE";
export type PromoKind = "flash-sales" | "bogo" | "bundles" | "auto-discounts";

interface Base { id: string; name: string; isActive: boolean; startsAt: string | null; endsAt: string | null; status: PromoStatus; createdAt: string }
export interface FlashSale extends Base { discountType: DiscountType; discountValue: string | number; productIds: string[]; categoryIds: string[] }
export interface Bogo extends Base { buyProductIds: string[]; buyQuantity: number; getProductIds: string[]; getQuantity: number; getDiscountType: DiscountType; getDiscountValue: string | number; maxUsesPerOrder: number | null }
export interface BundleItem { id: string; variantId: string; productId: string; productName: string; variantName: string; sku: string; quantity: number; unitPrice: number; lineMrp: number; active: boolean }
export interface Bundle extends Base { slug: string; description: string | null; bundlePrice: number; mrpTotal: number; savings: number; savingsPercent: number; items: BundleItem[] }
export type AutoCondition =
  | { type: "MIN_CART_VALUE"; value: number }
  | { type: "MIN_ITEM_COUNT"; value: number }
  | { type: "PRODUCT_IN_CART"; productIds: string[] }
  | { type: "CATEGORY_IN_CART"; categoryIds: string[] }
  | { type: "FIRST_ORDER" }
  | { type: "CUSTOMER_TAG"; tags: string[] };
export interface AutoDiscount extends Base { priority: number; stackingMode: StackingMode; conditions: AutoCondition[]; discountType: DiscountType; discountValue: string | number; maximumDiscount: string | number | null }

export type PromoRow = FlashSale | Bogo | Bundle | AutoDiscount;
export interface PromoQuery { page?: number; limit?: number; status?: PromoStatus; search?: string }

const base = (kind: PromoKind) => `/admin/promotions/${kind}`;
export const listPromos = <T extends PromoRow>(kind: PromoKind, q: PromoQuery = {}) => apiFetch<Paginated<T>>(`${base(kind)}${qs({ ...q })}`);
export const getPromo = <T extends PromoRow>(kind: PromoKind, id: string) => apiFetch<T>(`${base(kind)}/${id}`);
export const createPromo = <T extends PromoRow>(kind: PromoKind, body: Record<string, unknown>) => apiFetch<T>(base(kind), { method: "POST", body });
export const updatePromo = <T extends PromoRow>(kind: PromoKind, id: string, body: Record<string, unknown>) => apiFetch<T>(`${base(kind)}/${id}`, { method: "PATCH", body });
export const deletePromo = (kind: PromoKind, id: string) => apiFetch<unknown>(`${base(kind)}/${id}`, { method: "DELETE" });

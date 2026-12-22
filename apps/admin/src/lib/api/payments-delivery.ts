import { apiFetch, qs } from "./client";
import type { Media } from "./media";

/** Admin → Settings → Payments & Delivery. All money is integer paise. */
export type MethodCode = "ONLINE" | "COD" | "PARTIAL_COD" | "UPI_QR" | "WALLET";
export const CHECKOUT_METHODS: MethodCode[] = ["ONLINE", "COD", "PARTIAL_COD"];

export interface CodConfig { feeType: "FLAT" | "PERCENT"; feeFlatPaise: number; feePercentBp: number; feeMinPaise: number | null; feeMaxPaise: number | null; dailyCapPerCustomer: number | null; feeLabel: string }
export interface PartialCodConfig { advanceType: "FLAT" | "PERCENT"; advanceFlatPaise: number; advancePercentBp: number; rounding: "NONE" | "UP_TO_RUPEE" | "UP_TO_TEN" | "UP_TO_HUNDRED"; applyCodFee: boolean; refundAdvanceOnCancel: "REFUND" | "FORFEIT"; refundAdvanceOnRto: "REFUND" | "FORFEIT" }
export interface OnlineConfig { prepaidDiscountType: "NONE" | "PERCENT" | "FLAT"; prepaidDiscountPercentBp: number; prepaidDiscountFlatPaise: number; prepaidDiscountMaxPaise: number | null }

export interface PaymentMethod {
  id: string; code: MethodCode; label: string; description: string | null; iconMediaId: string | null; iconMedia: Media | null;
  isEnabled: boolean; isPrimary: boolean; sortOrder: number; minOrderPaise: number | null; maxOrderPaise: number | null;
  allowedPincodes: string[]; blockedPincodes: string[]; allowedStates: string[]; blockedStates: string[];
  blockedSegmentIds: string[]; excludedCategoryIds: string[]; excludedProductIds: string[]; config: Record<string, unknown>;
}
export type MethodPatch = Partial<Omit<PaymentMethod, "id" | "code" | "iconMedia" | "sortOrder">>;

export interface DeliveryConfig {
  mode: "FREE" | "FLAT" | "FREE_ABOVE" | "WEIGHT_SLABS"; flatPaise: number; freeAbovePaise: number | null;
  weightSlabs: { upToGrams: number; chargePaise: number }[]; useZones: boolean;
  express: { enabled: boolean; extraPaise: number; etaText: string }; defaultEtaText: string;
}
export interface GatewayStatus { id: "razorpay" | "cashfree" | "payu" | "ccavenue"; configured: boolean; active: boolean; fallback: boolean }
export interface Overview { methods: PaymentMethod[]; delivery: DeliveryConfig; gateways: GatewayStatus[]; activeZones: number }
export interface PaymentReport {
  from: string; to: string; shareOfOrders: Record<string, number>;
  rows: { method: string; orders: number; revenuePaise: number; codFeePaise: number; prepaidDiscountPaise: number; advancePaise: number; dueOnDeliveryPaise: number }[];
  codFeeCollectedPaise: number; codCollectedOnDeliveryPaise: number; deliveredCodOrders: number;
}

const B = "/admin/payments-delivery";
export const getOverview = () => apiFetch<Overview>(B);
export const updateMethod = (code: MethodCode, body: MethodPatch) => apiFetch<PaymentMethod>(`${B}/methods/${code}`, { method: "PATCH", body });
export const setPrimary = (code: MethodCode) => apiFetch<PaymentMethod[]>(`${B}/methods/${code}/primary`, { method: "POST" });
export const reorderMethods = (codes: MethodCode[]) => apiFetch<PaymentMethod[]>(`${B}/methods/reorder`, { method: "POST", body: { codes } });
export const saveDelivery = (config: DeliveryConfig) => apiFetch<DeliveryConfig>(`${B}/delivery`, { method: "PUT", body: { config } });
export const saveGateways = (active: string, fallback: string) => apiFetch<Overview>(`${B}/gateways`, { method: "PUT", body: { active, fallback } });
export const testGateway = (id: string) => apiFetch<{ ok: boolean; message?: string }>(`${B}/gateways/${id}/test`, { method: "POST" });
export const getPaymentReport = (from?: string, to?: string) => apiFetch<PaymentReport>(`${B}/reports${qs({ from, to })}`);

/** ₹ text ↔ paise. Inputs are rupees with up to 2 decimals; storage is paise. */
export const rupees = (p: number | null | undefined) => (p == null ? "" : (p / 100).toFixed(2).replace(/\.00$/, ""));
export const toPaise = (r: string) => (r.trim() === "" ? null : Math.round(Number(r) * 100));
export const inr = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

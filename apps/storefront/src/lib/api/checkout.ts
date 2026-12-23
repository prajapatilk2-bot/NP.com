import { apiFetch } from "./client";
import type { AddressInput } from "@/types/api";

/** Server pricing (PricingService). Everything is integer paise; the server re-checks all of it when the order is placed. */
export type OrderMethod = "PREPAID" | "COD" | "PARTIAL_COD" | "WALLET";
export type MethodCode = "ONLINE" | "COD" | "PARTIAL_COD";
export const ORDER_METHOD: Record<MethodCode, OrderMethod> = { ONLINE: "PREPAID", COD: "COD", PARTIAL_COD: "PARTIAL_COD" };

export interface QuotedMethod {
  code: MethodCode; label: string; description: string | null; iconUrl: string | null; isPrimary: boolean; eligible: boolean; reason: string | null;
  feePaise: number; feeLabel: string | null; savingPaise: number; walletPaise?: number; totalPaise: number; payNowPaise: number; dueOnDeliveryPaise: number;
}
export interface DeliveryQuote {
  speed: "STANDARD" | "EXPRESS"; chargePaise: number; standardChargePaise: number; expressAvailable: boolean; expressChargePaise: number | null;
  freeAbovePaise: number | null; amountToFreePaise: number; etaText: string; codAvailable: boolean;
}
export interface Breakdown {
  method: MethodCode | "WALLET"; subtotalPaise: number; discountPaise: number; deliveryPaise: number; codFeePaise: number; prepaidDiscountPaise: number; walletPaise: number;
  taxPaise: number; taxIncludedPaise: number; totalPaise: number; payNowPaise: number; dueOnDeliveryPaise: number; advancePaise: number;
}
/** NutroPact Cash for this customer + order. `applied*` is what the server would take from the wallet for the quoted options. */
export interface WalletQuote {
  label: string; cashPaise: number; promoPaise: number; balancePaise: number; usable: boolean; reason: string | null; applied: boolean;
  appliedPaise: number; appliedCashPaise: number; appliedPromoPaise: number; coversAll: boolean; allowWithCod: boolean; promoMaxPercentBp: number;
}
export interface CheckoutQuote { method: MethodCode | "WALLET"; wallet?: WalletQuote | null; breakdown: Breakdown; delivery: DeliveryQuote; methods: QuotedMethod[]; currency: "INR" }

export interface QuoteInput { cartId?: string; shippingAddressId?: string; shippingAddress?: AddressInput; paymentMethod?: OrderMethod; deliverySpeed?: "STANDARD" | "EXPRESS"; useWallet?: boolean }
export const getQuote = (input: QuoteInput) => apiFetch<CheckoutQuote>("/orders/quote", { cache: "no-store", method: "POST", body: input });

export interface PincodeCheck {
  pincode: string; etaText: string;
  standard: { chargePaise: number; freeAbovePaise: number | null; amountToFreePaise: number };
  express: { chargePaise: number | null } | null;
  cod: { available: boolean; feePaise: number; reason: string | null };
}
export const checkPincode = (pincode: string, amountPaise?: number, productId?: string) => {
  const q = new URLSearchParams();
  if (amountPaise != null) q.set("amountPaise", String(amountPaise));
  if (productId) q.set("productId", productId);
  return apiFetch<PincodeCheck>(`/checkout/pincode/${pincode}${q.size ? `?${q}` : ""}`, { cache: "no-store", auth: false });
};

export const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

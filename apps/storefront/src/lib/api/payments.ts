import type { AddressInput } from "@/types/api";
import type { GatewayInfo, RazorpayOrder } from "@/types/api";
import { apiFetch } from "./client";

export interface VerifyPaymentInput {
  orderId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}

export const createPaymentOrder = (orderId: string) => apiFetch<RazorpayOrder>("/payments/create-order", { cache: "no-store", method: "POST", body: { orderId } });
export const verifyPayment = (input: VerifyPaymentInput) => apiFetch<{ success: boolean; order: { orderNumber: string } }>("/payments/verify", { cache: "no-store", method: "POST", body: input });

/** Payment for the partial-COD token on the ACTIVE gateway; the order is created afterwards. `razorpayOrderId`/`keyId` are legacy aliases (Razorpay only). */
export interface TokenOrder extends RazorpayOrder { tokenAmount: number; remainingAmount: number; razorpayOrderId: string; keyId: string }
export const createTokenOrder = (input: { orderId: string; amount: number; cartId: string; name?: string; email?: string; phone?: string; shippingAddressId?: string; shippingAddress?: AddressInput; deliverySpeed?: "STANDARD" | "EXPRESS"; useWallet?: boolean }) => apiFetch<TokenOrder>("/payments/create-token-order", { cache: "no-store", method: "POST", body: input });
/** Is the token paid? (Verified server-side; Razorpay passes its checkout ids, other gateways need nothing.) */
export const verifyToken = (input: { tokenOrderId: string; tokenPaymentId?: string; tokenSignature?: string }) =>
  apiFetch<{ tokenOrderId: string; paid: boolean; tokenAmount: number; gateway: string }>("/payments/verify-token", { cache: "no-store", method: "POST", body: input });

export const getGatewayInfo = () => apiFetch<GatewayInfo>("/payments/gateway-info", { cache: "no-store" });
export const verifyGatewayPayment = (input: { orderId: string; gatewayOrderId: string; gatewayPaymentId?: string; signature?: string }) =>
  apiFetch<{ success: boolean; order: { orderNumber: string } }>("/payments/verify-gateway", { cache: "no-store", method: "POST", body: input });

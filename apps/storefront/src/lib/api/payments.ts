import type { RazorpayOrder } from "@/types/api";
import { apiFetch } from "./client";

export interface VerifyPaymentInput {
  orderId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}

export const createRazorpayOrder = (orderId: string) => apiFetch<RazorpayOrder>("/payments/create-order", { cache: "no-store", method: "POST", body: { orderId } });
export const verifyPayment = (input: VerifyPaymentInput) => apiFetch<{ success: boolean; order: { orderNumber: string } }>("/payments/verify", { cache: "no-store", method: "POST", body: input });

export interface TokenOrder { razorpayOrderId: string; amount: number; tokenAmount: number; currency: string; keyId: string; remainingAmount: number }
/** Razorpay order for the partial-COD token only; `orderId` is a client-generated pending reference. */
export const createTokenOrder = (input: { orderId: string; amount: number; cartId: string }) => apiFetch<TokenOrder>("/payments/create-token-order", { cache: "no-store", method: "POST", body: input });

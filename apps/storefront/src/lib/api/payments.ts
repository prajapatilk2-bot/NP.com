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

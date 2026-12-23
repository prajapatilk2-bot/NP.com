"use client";

import { useCallback, useState } from "react";
import { createPaymentOrder, createTokenOrder, verifyGatewayPayment, verifyPayment, verifyToken } from "@/lib/api/payments";
import { launchPayment, toSession } from "@/lib/payments/launch";
import type { AddressInput, Customer } from "@/types/api";

export type PayResult =
  | { status: "paid"; orderNumber: string }
  | { status: "failed" | "dismissed" | "unavailable" | "error"; message: string };

/** `tokenPaymentId` / `tokenSignature` exist only for gateways whose browser SDK returns them (Razorpay); the server verifies the rest itself. */
export type TokenResult =
  | { status: "paid"; tokenAmount: number; tokenOrderId: string; tokenPaymentId?: string; tokenSignature?: string }
  | { status: "failed" | "dismissed" | "unavailable" | "error"; message: string };

const UNAVAILABLE = "Payment system is being set up. Contact support.";
const who = (c: Customer | null) => ({ name: c ? `${c.firstName} ${c.lastName}`.trim() : undefined, email: c?.email, phone: c?.phone ?? undefined });

/** Gateway-agnostic payments: the API says which gateway is active and whether it is SDK or redirect; this hook just follows it. */
export function usePayment() {
  const [paying, setPaying] = useState(false);

  /** Pays an existing (unpaid) order and verifies it server-side. */
  const pay = useCallback(async (order: { orderId: string; orderNumber: string }, customer: Customer | null): Promise<PayResult> => {
    setPaying(true);
    try {
      const created = await createPaymentOrder(order.orderId);
      if (created.error) return created.error.status === 503 ? { status: "unavailable", message: UNAVAILABLE } : { status: "error", message: created.error.message };
      const session = toSession(created.data);
      const out = await launchPayment(session, { description: `Order ${order.orderNumber}`, customer: who(customer) });
      if (out.status !== "paid") return out;
      const v = out.signature && out.paymentId
        ? await verifyPayment({ orderId: order.orderId, razorpayOrderId: out.gatewayOrderId, razorpayPaymentId: out.paymentId, razorpaySignature: out.signature })
        : await verifyGatewayPayment({ orderId: order.orderId, gatewayOrderId: out.gatewayOrderId, gatewayPaymentId: out.paymentId });
      return v.data ? { status: "paid", orderNumber: v.data.order.orderNumber } : { status: "error", message: v.error?.message ?? "Payment verification failed. If money was deducted, contact support." };
    } finally {
      setPaying(false);
    }
  }, []);

  /**
   * Partial COD: pays ONLY the token (advance), before the order exists. The server confirms it (gateway signature / query / webhook)
   * and the order API re-checks it. `beforeRedirect` lets the checkout save its state, because PayU/CCAvenue leave the site.
   */
  const payToken = useCallback(async (input: { pendingRef: string; amount: number; cartId: string; contact?: { name?: string; email?: string; phone?: string }; address?: { shippingAddressId?: string; shippingAddress?: AddressInput }; deliverySpeed?: "STANDARD" | "EXPRESS"; useWallet?: boolean; beforeRedirect?: () => void }, customer: Customer | null): Promise<TokenResult> => {
    setPaying(true);
    try {
      const created = await createTokenOrder({ orderId: input.pendingRef, amount: input.amount, cartId: input.cartId, ...input.contact, ...input.address, ...(input.deliverySpeed ? { deliverySpeed: input.deliverySpeed } : {}), ...(input.useWallet ? { useWallet: true } : {}) });
      if (created.error) return created.error.status === 503 ? { status: "unavailable", message: UNAVAILABLE } : { status: "error", message: created.error.message };
      const session = toSession(created.data);
      const out = await launchPayment(session, { description: "Order confirmation payment", customer: { ...input.contact, ...who(customer) }, beforeRedirect: input.beforeRedirect });
      if (out.status !== "paid") return out;
      const v = await verifyToken({ tokenOrderId: out.gatewayOrderId, tokenPaymentId: out.paymentId, tokenSignature: out.signature });
      if (!v.data?.paid) return { status: "error", message: v.error?.message ?? "We could not confirm your payment yet. If money was deducted, wait a minute and retry, or contact support." };
      return { status: "paid", tokenAmount: v.data.tokenAmount, tokenOrderId: out.gatewayOrderId, tokenPaymentId: out.paymentId, tokenSignature: out.signature };
    } finally {
      setPaying(false);
    }
  }, []);

  /** Back from a redirect gateway: the API already verified and recorded the token; fetch its state. */
  const resumeToken = useCallback(async (tokenOrderId: string): Promise<TokenResult> => {
    const v = await verifyToken({ tokenOrderId });
    return v.data?.paid ? { status: "paid", tokenAmount: v.data.tokenAmount, tokenOrderId } : { status: "error", message: v.error?.message ?? "Your payment could not be confirmed. If money was deducted, contact support." };
  }, []);

  return { pay, payToken, resumeToken, paying };
}

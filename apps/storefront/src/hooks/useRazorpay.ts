"use client";

import { useCallback, useState } from "react";
import { createRazorpayOrder, createTokenOrder, verifyGatewayPayment, verifyPayment } from "@/lib/api/payments";
import type { Customer } from "@/types/api";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void; on: (event: string, cb: (r: { error?: { description?: string } }) => void) => void };
  }
}

const SCRIPT_ID = "razorpay-checkout";
const SCRIPT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

/** Loads checkout.js on demand (never in the critical path); resolves false if it can't be loaded. */
function loadRazorpay(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    const script = existing ?? Object.assign(document.createElement("script"), { id: SCRIPT_ID, src: SCRIPT_SRC, async: true });
    script.addEventListener("load", () => resolve(!!window.Razorpay));
    script.addEventListener("error", () => resolve(false));
    if (!existing) document.body.appendChild(script);
    // The lazyOnload <Script> may already have loaded between the check above and now.
    setTimeout(() => window.Razorpay && resolve(true), 50);
  });
}

declare global {
  interface Window { Cashfree?: (o: { mode: string }) => { checkout: (o: { paymentSessionId: string; redirectTarget: string }) => Promise<{ error?: { message?: string }; paymentDetails?: unknown; redirect?: boolean }> } }
}
function loadScript(id: string, src: string, ready: () => boolean): Promise<boolean> {
  if (ready()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = Object.assign(document.createElement("script"), { id, src, async: true });
    s.addEventListener("load", () => resolve(ready()));
    s.addEventListener("error", () => resolve(false));
    document.body.appendChild(s);
  });
}
/** Redirect-mode gateways (PayU, CCAvenue): POST the signed fields to the gateway; the browser leaves the site. */
function submitRedirectForm(url: string, fields: Record<string, string>) {
  const form = Object.assign(document.createElement("form"), { method: "POST", action: url });
  form.style.display = "none";
  for (const [k, v] of Object.entries(fields)) form.appendChild(Object.assign(document.createElement("input"), { type: "hidden", name: k, value: String(v) }));
  document.body.appendChild(form);
  form.submit();
}

export type PayResult =
  | { status: "paid"; orderNumber: string }
  | { status: "failed" | "dismissed" | "unavailable" | "error"; message: string };

export type TokenResult =
  | { status: "paid"; tokenAmount: number; tokenOrderId: string; tokenPaymentId: string; tokenSignature: string }
  | { status: "failed" | "dismissed" | "unavailable" | "error"; message: string };

/** Opens Razorpay for an existing (unpaid) order and verifies the payment server-side. */
export function useRazorpay() {
  const [paying, setPaying] = useState(false);

  const pay = useCallback(async (order: { orderId: string; orderNumber: string }, customer: Customer | null): Promise<PayResult> => {
    setPaying(true);
    try {
      const created = await createRazorpayOrder(order.orderId);
      if (created.error) {
        if (created.error.status === 503) return { status: "unavailable", message: "Payment system is being set up. Contact support." };
        return { status: "error", message: created.error.message };
      }
      const gw = created.data;
      if (gw.gateway && gw.gateway !== "razorpay") {
        if (gw.mode === "redirect" && gw.paymentUrl && gw.checkoutData) {
          submitRedirectForm(gw.paymentUrl, gw.checkoutData);
          return await new Promise<PayResult>(() => {}); // page navigates away; the API return URL sends the customer back
        }
        const sessionId = gw.checkoutData?.paymentSessionId;
        if (gw.gateway !== "cashfree" || !sessionId || !gw.gatewayOrderId) return { status: "error", message: "This payment method is not available right now." };
        if (!(await loadScript("cashfree-sdk", "https://sdk.cashfree.com/js/v3/cashfree.js", () => !!window.Cashfree)) || !window.Cashfree) return { status: "error", message: "Could not load the payment window. Check your connection and try again." };
        const result = await window.Cashfree({ mode: gw.checkoutData?.mode === "production" ? "production" : "sandbox" }).checkout({ paymentSessionId: sessionId, redirectTarget: "_modal" });
        if (result.error) return { status: "failed", message: result.error.message ?? "Payment failed. Please try again." };
        const v = await verifyGatewayPayment({ orderId: order.orderId, gatewayOrderId: gw.gatewayOrderId });
        return v.data ? { status: "paid", orderNumber: v.data.order.orderNumber } : { status: "dismissed", message: v.error?.message ?? "Payment was not completed. You can try again." };
      }
      if (!(await loadRazorpay()) || !window.Razorpay) return { status: "error", message: "Could not load the payment window. Check your connection and try again." };

      const rz = created.data;
      return await new Promise<PayResult>((resolve) => {
        const instance = new (window.Razorpay as NonNullable<Window["Razorpay"]>)({
          key: rz.keyId || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
          amount: rz.amount,
          currency: rz.currency,
          order_id: rz.razorpayOrderId,
          name: "NutroPact",
          description: `Order ${order.orderNumber}`,
          prefill: { name: customer ? `${customer.firstName} ${customer.lastName}`.trim() : undefined, email: customer?.email, contact: customer?.phone ?? undefined },
          theme: { color: "#FF6B00" },
          modal: { ondismiss: () => resolve({ status: "dismissed", message: "Payment was cancelled. You can try again." }) },
          handler: async (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
            const v = await verifyPayment({ orderId: order.orderId, razorpayOrderId: response.razorpay_order_id, razorpayPaymentId: response.razorpay_payment_id, razorpaySignature: response.razorpay_signature });
            resolve(v.data ? { status: "paid", orderNumber: v.data.order.orderNumber } : { status: "error", message: v.error?.message ?? "Payment verification failed. If money was deducted, contact support." });
          },
        });
        instance.on("payment.failed", (r) => resolve({ status: "failed", message: r.error?.description ?? "Payment failed. Please try again." }));
        instance.open();
      });
    } finally {
      setPaying(false);
    }
  }, []);

  /** Partial COD: pays ONLY the token. Nothing is verified here — the order API verifies the signature before accepting the order. */
  const payToken = useCallback(async (input: { pendingRef: string; amount: number; cartId: string }, customer: Customer | null): Promise<TokenResult> => {
    setPaying(true);
    try {
      const created = await createTokenOrder({ orderId: input.pendingRef, amount: input.amount, cartId: input.cartId });
      if (created.error) {
        if (created.error.status === 503) return { status: "unavailable", message: "Payment system is being set up. Contact support." };
        return { status: "error", message: created.error.message };
      }
      if (!(await loadRazorpay()) || !window.Razorpay) return { status: "error", message: "Could not load the payment window. Check your connection and try again." };
      const rz = created.data;
      return await new Promise<TokenResult>((resolve) => {
        const instance = new (window.Razorpay as NonNullable<Window["Razorpay"]>)({
          key: rz.keyId || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID, amount: rz.amount, currency: rz.currency, order_id: rz.razorpayOrderId, name: "NutroPact", description: "Order confirmation payment",
          prefill: { name: customer ? `${customer.firstName} ${customer.lastName}`.trim() : undefined, email: customer?.email, contact: customer?.phone ?? undefined },
          theme: { color: "#FF6B00" },
          modal: { ondismiss: () => resolve({ status: "dismissed", message: "Payment was cancelled. You can try again." }) },
          handler: (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => resolve({ status: "paid", tokenAmount: rz.tokenAmount, tokenOrderId: r.razorpay_order_id, tokenPaymentId: r.razorpay_payment_id, tokenSignature: r.razorpay_signature }),
        });
        instance.on("payment.failed", (r) => resolve({ status: "failed", message: r.error?.description ?? "Payment failed. Please try again." }));
        instance.open();
      });
    } finally {
      setPaying(false);
    }
  }, []);

  return { pay, payToken, paying };
}

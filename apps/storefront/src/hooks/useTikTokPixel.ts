"use client";

import { useMemo } from "react";
import { ttqTrack } from "@/lib/pixels";

export function useTikTokPixel() {
  return useMemo(() => ({
    trackViewContent: (productId: string, price?: number | null, eventId?: string) =>
      ttqTrack("ViewContent", { content_type: "product", content_id: productId, contents: [{ content_id: productId, quantity: 1, ...(price != null ? { price } : {}) }], currency: "INR", ...(price != null ? { value: price } : {}) }, eventId),
    trackAddToCart: (productId: string, price?: number | null, eventId?: string, quantity = 1) =>
      ttqTrack("AddToCart", { content_type: "product", content_id: productId, contents: [{ content_id: productId, quantity, ...(price != null ? { price } : {}) }], currency: "INR", ...(price != null ? { value: price * quantity } : {}) }, eventId),
    trackCompletePayment: (orderId: string, value: number, currency = "INR", productIds: string[] = []) =>
      ttqTrack("CompletePayment", { content_type: "product", contents: productIds.map((id) => ({ content_id: id })), value, currency, order_id: orderId }, `purchase_${orderId}`),
  }), []);
}

"use client";

import { useMemo } from "react";
import { fbqTrack } from "@/lib/pixels";

/** Meta Pixel events. `eventId` is the id also sent to the API (Meta de-duplicates the browser and CAPI events by it). No product names or categories are sent. */
export function useMetaPixel() {
  return useMemo(() => ({
    trackViewContent: (productId: string, _productName: string, price: number | null | undefined, currency = "INR", eventId?: string) =>
      fbqTrack("ViewContent", { content_ids: [productId], content_type: "product", ...(price != null ? { value: price } : {}), currency }, eventId),
    trackAddToCart: (productId: string, price: number | null | undefined, currency = "INR", eventId?: string, quantity = 1) =>
      fbqTrack("AddToCart", { content_ids: [productId], content_type: "product", ...(price != null ? { value: price * quantity } : {}), currency }, eventId),
    trackInitiateCheckout: (value: number, currency = "INR", numItems = 1, eventId?: string) =>
      fbqTrack("InitiateCheckout", { value, currency, num_items: numItems }, eventId),
    /** orderId = the order number; the event id is `purchase_<orderNumber>`, the same id the server sends. */
    trackPurchase: (orderId: string, revenue: number, currency = "INR", productIds: string[] = []) =>
      fbqTrack("Purchase", { value: revenue, currency, content_type: "product", content_ids: productIds, num_items: productIds.length || undefined }, `purchase_${orderId}`),
  }), []);
}

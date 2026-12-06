"use client";

import { useMemo } from "react";
import { pintrkTrack } from "@/lib/pixels";

/** Pinterest Tag events. Every call is wrapped in try/catch and is a no-op when the tag isn't configured, consented or loaded. */
export function usePinterestPixel() {
  return useMemo(() => {
    const safe = (fn: () => void) => { try { fn(); } catch { /* never affects the page */ } };
    return {
      trackPageVisit: () => safe(() => pintrkTrack("pagevisit")),
      trackViewCategory: (category: string) => safe(() => pintrkTrack("viewcategory", { category })),
      trackAddToCart: (productId: string, price?: number | null, currency = "INR") =>
        safe(() => pintrkTrack("addtocart", { ...(price != null ? { value: price } : {}), currency, line_items: [{ product_id: productId }] })),
      trackCheckout: (value: number, currency = "INR", orderId?: string) =>
        safe(() => pintrkTrack("checkout", { value, currency, ...(orderId ? { order_id: orderId } : {}) })),
    };
  }, []);
}

"use client";

import { useMemo } from "react";
import { GOOGLE_ADS_ID, GOOGLE_ADS_LABEL, gtagEvent } from "@/lib/pixels";

export interface GaItem { id: string; name?: string; price?: number; quantity?: number }
const toItems = (items: GaItem[]) => items.map((i) => ({ item_id: i.id, ...(i.name ? { item_name: i.name } : {}), ...(i.price != null ? { price: i.price } : {}), quantity: i.quantity ?? 1 }));

/** GA4 + Google Ads (browser). The purchase's transaction_id lets GA4 de-duplicate against the server-side Measurement Protocol purchase. */
export function useGoogleAnalytics() {
  return useMemo(() => ({
    trackViewItem: (productId: string, productName: string, price?: number | null) =>
      gtagEvent("view_item", { currency: "INR", ...(price != null ? { value: price } : {}), items: toItems([{ id: productId, name: productName, price: price ?? undefined }]) }),
    trackAddToCart: (productId: string, price?: number | null, quantity = 1) =>
      gtagEvent("add_to_cart", { currency: "INR", ...(price != null ? { value: price * quantity } : {}), items: toItems([{ id: productId, price: price ?? undefined, quantity }]) }),
    trackBeginCheckout: (value: number, items: GaItem[] = []) => gtagEvent("begin_checkout", { currency: "INR", value, items: toItems(items) }),
    trackPurchase: (orderId: string, value: number, currency = "INR", items: GaItem[] = []) => {
      gtagEvent("purchase", { transaction_id: orderId, value, currency, items: toItems(items) });
      if (GOOGLE_ADS_ID && GOOGLE_ADS_LABEL) gtagEvent("conversion", { send_to: `${GOOGLE_ADS_ID}/${GOOGLE_ADS_LABEL}`, value, currency, transaction_id: orderId });
    },
  }), []);
}

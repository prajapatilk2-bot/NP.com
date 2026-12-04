"use client";

import { useMemo } from "react";
import { useGoogleAnalytics } from "./useGoogleAnalytics";
import { useMetaPixel } from "./useMetaPixel";
import { useTikTokPixel } from "./useTikTokPixel";

/** Fires the same event on all three pixels. Pass the id returned by analytics `track()` as `eventId` so the server-side copy de-duplicates. */
export function useAdPixels() {
  const meta = useMetaPixel(), ga = useGoogleAnalytics(), tt = useTikTokPixel();
  return useMemo(() => ({
    viewContent: (p: { productId: string; name: string; price?: number | null; eventId?: string }) => {
      meta.trackViewContent(p.productId, p.name, p.price, "INR", p.eventId); ga.trackViewItem(p.productId, p.name, p.price); tt.trackViewContent(p.productId, p.price, p.eventId);
    },
    addToCart: (p: { productId: string; price?: number | null; quantity?: number; eventId?: string }) => {
      meta.trackAddToCart(p.productId, p.price, "INR", p.eventId, p.quantity); ga.trackAddToCart(p.productId, p.price, p.quantity); tt.trackAddToCart(p.productId, p.price, p.eventId, p.quantity);
    },
    initiateCheckout: (p: { value: number; itemCount: number; items?: { id: string; price?: number; quantity?: number }[]; eventId?: string }) => {
      meta.trackInitiateCheckout(p.value, "INR", p.itemCount, p.eventId); ga.trackBeginCheckout(p.value, p.items);
    },
    purchase: (p: { orderNumber: string; value: number; items: { id: string; name?: string; price?: number; quantity?: number }[] }) => {
      const ids = p.items.map((i) => i.id);
      meta.trackPurchase(p.orderNumber, p.value, "INR", ids); ga.trackPurchase(p.orderNumber, p.value, "INR", p.items); tt.trackCompletePayment(p.orderNumber, p.value, "INR", ids);
    },
  }), [meta, ga, tt]);
}

"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { FlashSale } from "@/types/api";

const Ctx = createContext<FlashSale[]>([]);

/** Active flash sales, fetched on the server (revalidate: 300) and shared with every price display. */
export function FlashSaleProvider({ sales, children }: { sales: FlashSale[]; children: ReactNode }) {
  return <Ctx.Provider value={sales}>{children}</Ctx.Provider>;
}

const priceUnder = (s: FlashSale, price: number) => Math.max(0, Math.round((s.discountType === "PERCENTAGE" ? price * (1 - s.discountValue / 100) : price - s.discountValue) * 100) / 100);

/** The best (cheapest) running sale for a product, or null. Mirrors the server's pricing; the cart is always authoritative. */
export function useFlashPrice(productId: string | undefined, price: number | string | null | undefined): { salePrice: number; sale: FlashSale } | null {
  const sales = useContext(Ctx);
  const p = price == null ? NaN : Number(price);
  if (!productId || !Number.isFinite(p) || p <= 0) return null;
  const now = Date.now();
  let best: { salePrice: number; sale: FlashSale } | null = null;
  for (const s of sales) {
    if (new Date(s.startsAt).getTime() > now || new Date(s.endsAt).getTime() < now) continue;
    if (!s.wholeCatalogue && !s.productIds.includes(productId)) continue;
    const salePrice = priceUnder(s, p);
    if (salePrice < p && (!best || salePrice < best.salePrice)) best = { salePrice, sale: s };
  }
  return best;
}

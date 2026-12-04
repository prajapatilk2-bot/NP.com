import type { Product, ProductVariant } from "@/types/api";
import { percentOff, toNumber } from "./format";

/** Normalised shape used by cards (works for products, wishlist entries and featured fallbacks). */
export interface CardProduct {
  id: string;
  slug: string;
  name: string;
  image: { url: string; alt: string } | null;
  price: number | null;
  comparePrice: number | null;
  priceFrom: boolean; // multiple variants with different prices → "From ₹X"
  inStock: boolean;
  isFeatured: boolean;
  isNew: boolean;
  /** Set only when the product has exactly one purchasable variant (card can add-to-cart directly). */
  singleVariantId: string | null;
  product?: Product; // full product when known (enables quick view)
}

export function cheapestVariant(variants: ProductVariant[]): ProductVariant | undefined {
  return [...variants].sort((a, b) => toNumber(a.price) - toNumber(b.price))[0];
}

const NEW_WINDOW_MS = 30 * 86_400_000;

export function toCardProduct(p: Product): CardProduct {
  const cheapest = cheapestVariant(p.variants);
  const img = p.images[0];
  const prices = new Set(p.variants.map((v) => toNumber(v.price)));
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    image: img ? { url: img.url, alt: img.altText ?? p.name } : null,
    price: cheapest ? toNumber(cheapest.price) : p.minPrice,
    comparePrice: cheapest?.comparePrice ? toNumber(cheapest.comparePrice) : null,
    priceFrom: prices.size > 1,
    inStock: p.inStock,
    isFeatured: p.isFeatured,
    isNew: Date.now() - new Date(p.createdAt).getTime() < NEW_WINDOW_MS,
    singleVariantId: p.variants.length === 1 && p.variants[0]?.inStock ? p.variants[0].id : null,
    product: p,
  };
}

export const hasSale = (c: CardProduct) => c.price !== null && c.comparePrice !== null && percentOff(c.price, c.comparePrice) > 0;

export type StockState = { kind: "out" } | { kind: "low"; left: number } | { kind: "in" };

export function stockState(v: ProductVariant | undefined): StockState {
  if (!v || v.availableQuantity <= 0) return { kind: "out" };
  if (v.availableQuantity <= v.lowStockThreshold) return { kind: "low", left: v.availableQuantity };
  return { kind: "in" };
}

"use client";

import { Heart } from "lucide-react";
import { ProductGrid } from "@/components/product/ProductGrid";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useWishlist } from "@/hooks/useWishlist";
import { toNumber } from "@/lib/format";
import type { CardProduct } from "@/lib/product-utils";

export function WishlistView() {
  const { items: entries, isLoading } = useWishlist();
  const products: CardProduct[] = entries.map(({ product: p }) => ({
    id: p.id, slug: p.slug, name: p.name,
    image: p.images[0] ? { url: p.images[0].url, alt: p.images[0].altText ?? p.name } : null,
    price: p.startingPrice === null ? null : toNumber(p.startingPrice), comparePrice: null, priceFrom: false,
    inStock: true, isFeatured: false, isNew: false, singleVariantId: null,
  }));
  return (
    <div>
      <h1 className="mb-6 font-display text-2xl font-extrabold text-secondary">Wishlist</h1>
      {isLoading ? <Skeleton className="h-48 w-full rounded-xl" /> : products.length === 0 ? <EmptyState icon={Heart} heading="Your wishlist is empty" subtext="Tap the heart on any product to save it here." cta={{ label: "Browse products", href: "/products" }} /> : <ProductGrid products={products} priorityCount={0} />}
    </div>
  );
}

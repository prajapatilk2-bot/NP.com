"use client";

import Link from "next/link";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { SafeImage } from "@/components/ui/SafeImage";
import { cheapestVariant, stockState } from "@/lib/product-utils";
import type { Product } from "@/types/api";
import { AddToCartButton } from "./AddToCartButton";
import { PriceDisplay } from "./PriceDisplay";
import { ProductVariantSelector } from "./ProductVariantSelector";

export function QuickView({ product, open, onOpenChange }: { product: Product; open: boolean; onOpenChange: (o: boolean) => void }) {
  const firstAvailable = product.variants.find((v) => v.inStock) ?? cheapestVariant(product.variants);
  const [variantId, setVariantId] = useState<string | null>(firstAvailable?.id ?? null);
  const variant = product.variants.find((v) => v.id === variantId);
  const stock = stockState(variant);
  const img = product.images[0];

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={product.name} className="max-w-2xl">
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="relative aspect-square overflow-hidden rounded-xl bg-zinc-50">
          <SafeImage src={img?.url} alt={img?.altText ?? product.name} fill sizes="(min-width: 640px) 300px, 90vw" className="object-cover" />
        </div>
        <div className="flex flex-col gap-4">
          <PriceDisplay productId={product.id} price={variant?.price ?? product.minPrice} comparePrice={variant?.comparePrice} size="lg" />
          {product.shortDescription && <p className="text-sm text-zinc-600">{product.shortDescription}</p>}
          <ProductVariantSelector variants={product.variants} selectedId={variantId} onSelect={setVariantId} />
          <p className={stock.kind === "out" ? "text-sm font-medium text-error" : stock.kind === "low" ? "text-sm font-medium text-warning" : "text-sm font-medium text-success"}>
            {stock.kind === "out" ? "Out of Stock" : stock.kind === "low" ? `Low Stock — ${stock.left} left` : "In Stock"}
          </p>
          <AddToCartButton variantId={variantId} productId={product.id} showQuantity maxQuantity={Math.min(10, variant?.availableQuantity ?? 1)} disabled={stock.kind === "out"} size="md" />
          <Link href={`/products/${product.slug}`} className="text-sm font-semibold text-primary hover:underline" onClick={() => onOpenChange(false)}>View full details →</Link>
        </div>
      </div>
    </Modal>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useAdPixels } from "@/hooks/useAdPixels";
import { track } from "@/lib/analytics";
import { stockState } from "@/lib/product-utils";
import { formatINR } from "@/lib/format";
import type { Product } from "@/types/api";
import { AddToCartButton } from "./AddToCartButton";
import { PincodeChecker } from "./PincodeChecker";
import { PriceDisplay } from "./PriceDisplay";
import { ProductVariantSelector } from "./ProductVariantSelector";
import { QuantitySelector } from "./QuantitySelector";
import { Badge } from "@/components/ui/Badge";

/** Purchase panel. Isolated client component: the product page renders fully even if the cart API is down. */
export function ProductPurchase({ product }: { product: Product }) {
  const first = product.variants.find((v) => v.inStock) ?? product.variants[0];
  const [variantId, setVariantId] = useState<string | null>(first?.id ?? null);
  const [qty, setQty] = useState(1);
  const variant = product.variants.find((v) => v.id === variantId);
  const stock = stockState(variant);

  const pixels = useAdPixels();
  useEffect(() => {
    const price = product.minPrice ?? (first ? Number(first.price) : null);
    const eventId = track("PRODUCT_VIEW", { productId: product.id, name: product.name, ...(price != null ? { price } : {}) });
    pixels.viewContent({ productId: product.id, name: product.name, price, eventId, category: product.categories?.[0]?.name });
  }, [product.id, product.name]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setQty((q) => Math.min(q, Math.max(1, variant?.availableQuantity ?? 1))); }, [variant]);

  const memberPrice = product.memberPrice ?? null;
  const isFree = product.isFreeForMembers;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        {isFree && (
          <Badge variant="neutral">Free for Members</Badge>
        )}
        {!isFree && memberPrice != null && (
          <Badge variant="neutral" className="border">Member Price: {formatINR(memberPrice)}</Badge>
        )}
        <PriceDisplay productId={product.id} price={variant?.price ?? product.minPrice} comparePrice={memberPrice != null && !isFree ? variant?.price ?? product.minPrice : undefined} size="lg" />
      </div>
      {isFree && (
        <p className="text-sm font-semibold text-success">This product is free for members.</p>
      )}
      {!isFree && memberPrice != null && (
        <p className="text-sm text-zinc-500">Log in as a member to see member pricing.</p>
      )}
      <ProductVariantSelector variants={product.variants} selectedId={variantId} onSelect={setVariantId} />
      <p className={stock.kind === "out" ? "text-sm font-semibold text-error" : stock.kind === "low" ? "text-sm font-semibold text-warning" : "text-sm font-semibold text-success"}>
        {stock.kind === "out" ? "Out of Stock" : stock.kind === "low" ? `Low Stock — only ${stock.left} left` : "In Stock"}
      </p>
      <div className="flex items-stretch gap-3">
        <QuantitySelector value={qty} onChange={setQty} max={Math.min(10, Math.max(1, variant?.availableQuantity ?? 1))} disabled={stock.kind === "out"} />
        <AddToCartButton variantId={variantId} productId={product.id} quantity={qty} disabled={stock.kind === "out"} className="flex-1" fullWidth />
      </div>
      <PincodeChecker productId={product.id} amountPaise={Math.round(Number(variant?.price ?? product.minPrice ?? 0) * 100) * qty} />
    </div>
  );
}

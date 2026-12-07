"use client";

import Link from "next/link";
import { Eye, Heart } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { SafeImage } from "@/components/ui/SafeImage";
import { useFlashPrice } from "@/context/FlashSaleContext";
import { useWishlist } from "@/hooks/useWishlist";
import { cn } from "@/lib/cn";
import { hasSale, type CardProduct } from "@/lib/product-utils";
import { AddToCartButton } from "./AddToCartButton";
import { PriceDisplay } from "./PriceDisplay";
import { QuickView } from "./QuickView";

interface ProductCardProps {
  product: CardProduct;
  priority?: boolean;
  /** Optional extra action (e.g. "Remove" on the wishlist page). */
  onRemove?: () => void;
}

export function ProductCard({ product: p, priority, onRemove }: ProductCardProps) {
  const { has, toggle } = useWishlist();
  const [quickView, setQuickView] = useState(false);
  const wished = has(p.id);
  const flash = useFlashPrice(p.id, p.price);
  const href = `/products/${p.slug}`;

  return (
    <article className="card group relative flex h-full flex-col overflow-hidden transition-shadow hover:shadow-md">
      <div className="relative aspect-square overflow-hidden bg-zinc-50">
        <Link href={href} aria-label={p.name} className="block h-full">
          <SafeImage src={p.image?.url} alt={p.image?.alt ?? p.name} fill sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw" priority={priority} className="object-cover transition-transform duration-300 group-hover:scale-105" />
        </Link>
        <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
          {(hasSale(p) || !!flash) && <Badge variant="sale">SALE</Badge>}
          {!p.inStock && <Badge variant="out-of-stock">Out of stock</Badge>}
          {p.inStock && p.isNew && !hasSale(p) && !flash && <Badge variant="new">NEW</Badge>}
        </div>
        <button
          type="button"
          aria-label={wished ? "Remove from wishlist" : "Add to wishlist"}
          aria-pressed={wished}
          onClick={() => void toggle(p.id)}
          className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 shadow-sm hover:bg-white"
        >
          <Heart className={cn("h-5 w-5", wished ? "fill-error text-error" : "text-zinc-600")} />
        </button>
        {p.product && (
          <button type="button" onClick={() => setQuickView(true)} className="absolute inset-x-3 bottom-3 hidden items-center justify-center gap-2 rounded-xl bg-white/95 py-2 text-sm font-semibold text-secondary shadow-sm backdrop-blur transition-opacity hover:bg-white md:flex md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100">
            <Eye className="h-4 w-4" /> Quick view
          </button>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3 sm:p-4">
        <h3 className="line-clamp-2 min-h-[2.5rem] text-sm font-semibold text-secondary sm:text-base">
          <Link href={href} className="hover:text-primary">{p.name}</Link>
        </h3>
        <PriceDisplay productId={p.id} price={p.price} comparePrice={p.comparePrice} from={p.priceFrom} size="sm" />
        <div className="mt-auto pt-2">
          {onRemove ? (
            <Button type="button" variant="outline" size="sm" className="w-full" onClick={onRemove}>Remove</Button>
          ) : p.singleVariantId ? (
            <AddToCartButton variantId={p.singleVariantId} productId={p.id} size="sm" fullWidth />
          ) : (
            <Button asChild variant={p.inStock ? "outline" : "ghost"} size="sm" className="w-full"><Link href={href}>{p.inStock ? "Select options" : "View product"}</Link></Button>
          )}
        </div>
      </div>
      {p.product && <QuickView product={p.product} open={quickView} onOpenChange={setQuickView} />}
    </article>
  );
}

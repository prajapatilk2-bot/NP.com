"use client";

import Link from "next/link";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { QuantitySelector } from "@/components/product/QuantitySelector";
import { SafeImage } from "@/components/ui/SafeImage";
import { useCart } from "@/context/CartContext";
import { formatINR } from "@/lib/format";
import type { CartItem as CartItemType } from "@/types/api";

export function CartItem({ item, compact, onNavigate }: { item: CartItemType; compact?: boolean; onNavigate?: () => void }) {
  const { updateQty, removeItem } = useCart();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<boolean>) => {
    setBusy(true);
    await fn();
    setBusy(false);
  };
  const max = Math.max(1, Math.min(10, item.availableQuantity));

  return (
    <li className={`flex gap-3 ${busy ? "opacity-60" : ""}`}>
      <Link href={`/products/${item.productSlug}`} onClick={onNavigate} className={`relative shrink-0 overflow-hidden rounded-xl bg-zinc-50 ${compact ? "h-20 w-20" : "h-24 w-24 sm:h-28 sm:w-28"}`}>
        <SafeImage src={item.image?.url} alt={item.image?.altText ?? item.productName} fill sizes="112px" className="object-cover" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <Link href={`/products/${item.productSlug}`} onClick={onNavigate} className="line-clamp-2 text-sm font-semibold text-secondary hover:text-primary">{item.productName}</Link>
            <p className="text-xs text-zinc-500">{item.variantName}</p>
          </div>
          <button type="button" aria-label={`Remove ${item.productName}`} disabled={busy} onClick={() => void run(() => removeItem(item.id))} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-error"><Trash2 className="h-4 w-4" /></button>
        </div>
        {(item.unavailable || item.outOfStock) && <p className="mt-1 text-xs font-medium text-error">{item.unavailable ? "No longer available — remove to continue" : item.availableQuantity > 0 ? `Only ${item.availableQuantity} left` : "Out of stock"}</p>}
        {(item.flashDiscount ?? 0) > 0 && <p className="mt-1 text-xs font-semibold text-error">⚡ {item.flashSale?.name ?? "Flash sale"} · −{formatINR(item.flashDiscount ?? 0)}</p>}
        {(item.bogoDiscount ?? 0) > 0 && <p className="mt-1 text-xs font-semibold text-success">Buy &amp; get offer · −{formatINR(item.bogoDiscount ?? 0)}</p>}
        {item.priceChanged && !item.unavailable && <p className="mt-1 text-xs text-warning">Price updated since you added this item</p>}
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          <QuantitySelector size="sm" value={item.quantity} max={max} disabled={busy || item.unavailable} onChange={(q) => void run(() => updateQty(item.id, q))} />
          <div className="text-right">
            {(item.promoDiscount ?? 0) > 0 && item.lineTotalAfterPromos != null ? (
              <>
                <p className="text-sm font-bold text-secondary">{formatINR(item.lineTotalAfterPromos)}</p>
                <p className="text-xs text-zinc-400 line-through">{formatINR(item.lineTotal)}</p>
              </>
            ) : <p className="text-sm font-bold text-secondary">{formatINR(item.lineTotal)}</p>}
            {item.quantity > 1 && <p className="text-xs text-zinc-500">{formatINR(item.unitPrice)} each</p>}
          </div>
        </div>
      </div>
    </li>
  );
}

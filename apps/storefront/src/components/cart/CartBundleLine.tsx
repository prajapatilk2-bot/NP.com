"use client";

import Link from "next/link";
import { Package, Trash2 } from "lucide-react";
import { useState } from "react";
import { QuantitySelector } from "@/components/product/QuantitySelector";
import { SafeImage } from "@/components/ui/SafeImage";
import { useCart } from "@/context/CartContext";
import { formatINR } from "@/lib/format";
import type { CartBundleLine as Line } from "@/types/api";

/** A bundle in the cart: one line at the bundle price, with its contents listed underneath. */
export function CartBundleLine({ line, compact, onNavigate }: { line: Line; compact?: boolean; onNavigate?: () => void }) {
  const { updateBundleQty, removeBundle } = useCart();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<boolean>) => { setBusy(true); await fn(); setBusy(false); };
  return (
    <li className={`flex gap-3 ${busy ? "opacity-60" : ""}`}>
      <Link href={`/bundles/${line.slug}`} onClick={onNavigate} className={`relative shrink-0 overflow-hidden rounded-xl bg-zinc-50 ${compact ? "h-20 w-20" : "h-24 w-24 sm:h-28 sm:w-28"}`}>
        <SafeImage src={line.image} alt={line.name} fill sizes="112px" className="object-cover" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <Link href={`/bundles/${line.slug}`} onClick={onNavigate} className="line-clamp-2 text-sm font-semibold text-secondary hover:text-primary">{line.name}</Link>
            <p className="flex items-center gap-1 text-xs text-primary"><Package className="h-3 w-3" /> Bundle{line.savings > 0 && <> · you save {formatINR(line.savings)}</>}</p>
          </div>
          <button type="button" aria-label={`Remove ${line.name}`} disabled={busy} onClick={() => void run(() => removeBundle(line.id))} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-error"><Trash2 className="h-4 w-4" /></button>
        </div>
        <ul className="mt-1 space-y-0.5 text-xs text-zinc-500">{line.items.map((i) => <li key={i.variantId}>{i.quantity}× {i.productName} — {i.variantName}</li>)}</ul>
        {(line.unavailable || line.outOfStock) && <p className="mt-1 text-xs font-medium text-error">{line.unavailable ? "No longer available — remove to continue" : "Not enough stock for this quantity"}</p>}
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          <QuantitySelector size="sm" value={line.quantity} max={10} disabled={busy || line.unavailable} onChange={(q) => void run(() => updateBundleQty(line.id, q))} />
          <div className="text-right">
            <p className="text-sm font-bold text-secondary">{formatINR(line.lineTotalAfterPromos)}</p>
            {line.mrpTotal > line.priceTotal && <p className="text-xs text-zinc-400 line-through">{formatINR(line.mrpTotal)}</p>}
          </div>
        </div>
      </div>
    </li>
  );
}

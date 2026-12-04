"use client";

import { Check, ShoppingBag } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useCart } from "@/context/CartContext";
import { cn } from "@/lib/cn";
import { QuantitySelector } from "./QuantitySelector";

interface AddToCartButtonProps {
  variantId: string | null;
  productId?: string;
  /** Controlled quantity (PDP). When omitted and showQuantity is set, the button manages its own. */
  quantity?: number;
  showQuantity?: boolean;
  maxQuantity?: number;
  disabled?: boolean;
  disabledLabel?: string;
  size?: "sm" | "md" | "lg";
  fullWidth?: boolean;
  label?: string;
  className?: string;
}

/** Loading state → success animation (check pops in for ~1.6s) → back to idle. */
export function AddToCartButton({ variantId, productId, quantity, showQuantity, maxQuantity = 10, disabled, disabledLabel = "Out of Stock", size = "lg", fullWidth, label = "Add to Cart", className }: AddToCartButtonProps) {
  const { addItem } = useCart();
  const [loading, setLoading] = useState(false);
  const [added, setAdded] = useState(false);
  const [ownQty, setOwnQty] = useState(1);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const qty = quantity ?? ownQty;

  useEffect(() => () => clearTimeout(timer.current), []);

  const onClick = async () => {
    if (!variantId || loading) return;
    setLoading(true);
    const ok = await addItem(variantId, qty, { productId });
    setLoading(false);
    if (ok) {
      setAdded(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setAdded(false), 1600);
    }
  };

  const unavailable = disabled || !variantId;
  return (
    <div className={cn("flex items-stretch gap-3", fullWidth && "w-full", className)}>
      {showQuantity && quantity === undefined && <QuantitySelector value={ownQty} onChange={setOwnQty} max={maxQuantity} disabled={unavailable} />}
      <Button type="button" size={size} loading={loading} disabled={unavailable} onClick={onClick} className={cn("relative overflow-hidden", fullWidth || showQuantity ? "flex-1" : "", added && "!bg-success")}>
        {!loading && (
          <span className={cn("inline-flex items-center gap-2 transition-transform duration-300", added && "scale-110")}>
            {added ? <Check className="h-5 w-5 animate-in zoom-in" aria-hidden /> : <ShoppingBag className="h-5 w-5" aria-hidden />}
            {unavailable ? disabledLabel : added ? "Added!" : label}
          </span>
        )}
      </Button>
    </div>
  );
}

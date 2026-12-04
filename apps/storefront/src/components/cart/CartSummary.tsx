import { FREE_SHIPPING_THRESHOLD } from "@/lib/site";
import { formatINR } from "@/lib/format";
import type { CartSummary as CartSummaryType } from "@/types/api";

/**
 * Shipping is computed server-side when the order is placed (Settings: shipping.*), so the cart can only
 * hint at it. TODO: show the exact figure once the API exposes a shipping quote.
 */
export function CartSummary({ cart }: { cart: CartSummaryType }) {
  const freeShipping = cart.appliedCoupon?.freeShipping || cart.subtotal - cart.discountAmount >= FREE_SHIPPING_THRESHOLD;
  return (
    <dl className="space-y-2.5 text-sm">
      <div className="flex justify-between"><dt className="text-zinc-600">Subtotal</dt><dd className="font-medium">{formatINR(cart.subtotal)}</dd></div>
      {cart.discountAmount > 0 && (
        <div className="flex justify-between text-success"><dt>Discount{cart.appliedCoupon ? ` (${cart.appliedCoupon.code})` : ""}</dt><dd className="font-medium">−{formatINR(cart.discountAmount)}</dd></div>
      )}
      <div className="flex justify-between">
        <dt className="text-zinc-600">Shipping</dt>
        <dd className="font-medium">{freeShipping ? <span className="text-success">Free</span> : <span className="text-zinc-500">Free above {formatINR(FREE_SHIPPING_THRESHOLD)}</span>}</dd>
      </div>
      <div className="flex justify-between border-t border-zinc-200 pt-3 text-base"><dt className="font-semibold text-secondary">Total</dt><dd className="font-bold text-secondary">{formatINR(cart.total)}</dd></div>
    </dl>
  );
}

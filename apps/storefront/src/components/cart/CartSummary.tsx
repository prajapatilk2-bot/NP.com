import { ChevronDown } from "lucide-react";
import { FREE_SHIPPING_THRESHOLD } from "@/lib/site";
import { formatINR } from "@/lib/format";
import type { CartSummary as CartSummaryType } from "@/types/api";

const TYPE_LABEL = { FLASH_SALE: "Flash sale", BOGO: "Buy & get", BUNDLE: "Bundle", AUTO_DISCOUNT: "Offer" } as const;

/**
 * Shipping is computed server-side when the order is placed (Settings: shipping.*), so the cart can only
 * hint at it. TODO: show the exact figure once the API exposes a shipping quote.
 */
export function CartSummary({ cart }: { cart: CartSummaryType }) {
  const freeShipping = cart.appliedCoupon?.freeShipping || cart.subtotal - cart.discountAmount >= FREE_SHIPPING_THRESHOLD;
  const promo = cart.promotions;
  const promoSavings = promo ? promo.flashSaleDiscount + promo.bogoDiscount + promo.bundleSavings + promo.autoDiscount : 0;
  const coupon = cart.couponDiscount ?? (promo ? promo.couponDiscount : cart.discountAmount);
  return (
    <dl className="space-y-2.5 text-sm">
      <div className="flex justify-between"><dt className="text-zinc-600">Subtotal</dt><dd className="font-medium">{formatINR(cart.subtotal)}</dd></div>
      {promoSavings > 0 && promo && (
        <div className="text-success">
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between">
              <dt className="flex items-center gap-1">Promotions applied <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden /></dt>
              <dd className="font-medium">−{formatINR(promoSavings)}</dd>
            </summary>
            <ul className="mt-1.5 space-y-1 pl-3 text-xs text-zinc-600">
              {promo.applied.map((a) => <li key={`${a.type}-${a.id}`} className="flex justify-between gap-3"><span>{TYPE_LABEL[a.type]}: {a.name}{a.detail ? ` (${a.detail})` : ""}</span><span className="shrink-0 text-success">−{formatINR(a.amount)}</span></li>)}
            </ul>
          </details>
        </div>
      )}
      {coupon > 0 && (
        <div className="flex justify-between text-success"><dt>{promo ? "Coupon" : "Discount"}{cart.appliedCoupon ? ` (${cart.appliedCoupon.code})` : ""}</dt><dd className="font-medium">−{formatINR(coupon)}</dd></div>
      )}
      <div className="flex justify-between">
        <dt className="text-zinc-600">Shipping</dt>
        <dd className="font-medium">{freeShipping ? <span className="text-success">Free</span> : <span className="text-zinc-500">Free above {formatINR(FREE_SHIPPING_THRESHOLD)}</span>}</dd>
      </div>
      <div className="flex justify-between border-t border-zinc-200 pt-3 text-base"><dt className="font-semibold text-secondary">Total</dt><dd className="font-bold text-secondary">{formatINR(cart.total)}</dd></div>
    </dl>
  );
}

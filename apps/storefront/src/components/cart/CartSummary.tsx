import { ChevronDown } from "lucide-react";
import { type CheckoutQuote, inr } from "@/lib/api/checkout";
import { formatINR } from "@/lib/format";
import type { CartSummary as CartSummaryType } from "@/types/api";

const TYPE_LABEL = { FLASH_SALE: "Flash sale", BOGO: "Buy & get", BUNDLE: "Bundle", AUTO_DISCOUNT: "Offer" } as const;

/** "Add ₹X more for free delivery" with a progress bar. Figures come from the server's delivery rule. */
export function FreeDeliveryNudge({ amountToFreePaise, freeAbovePaise }: { amountToFreePaise: number; freeAbovePaise: number | null }) {
  if (!freeAbovePaise) return null;
  const done = amountToFreePaise <= 0;
  const pct = Math.min(100, Math.round(((freeAbovePaise - amountToFreePaise) / freeAbovePaise) * 100));
  return (
    <div className="rounded-xl bg-primary/5 p-3 text-sm" data-testid="free-delivery-nudge">
      <p className={done ? "font-semibold text-success" : "text-secondary"}>{done ? "You’ve unlocked free delivery" : <>Add <strong>{inr(amountToFreePaise)}</strong> more for free delivery</>}</p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-200" aria-hidden><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

/**
 * Without a quote (cart page) delivery is the store-wide estimate; with a quote (checkout) every line is the server's figure
 * for the chosen address, payment method and delivery speed — the same numbers the order will be created with.
 */
export function CartSummary({ cart, quote }: { cart: CartSummaryType; quote?: CheckoutQuote | null }) {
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
      {quote ? <QuoteLines q={quote} /> : <>
        <div className="flex justify-between">
          <dt className="text-zinc-600">Delivery</dt>
          <dd className="font-medium">{!cart.delivery ? "—" : cart.delivery.chargePaise === 0 ? <span className="text-success">Free</span> : inr(cart.delivery.chargePaise)}</dd>
        </div>
        <div className="flex justify-between border-t border-zinc-200 pt-3 text-base"><dt className="font-semibold text-secondary">Total</dt><dd className="font-bold text-secondary">{formatINR(cart.total + (cart.delivery?.chargePaise ?? 0) / 100)}</dd></div>
        {cart.delivery && <FreeDeliveryNudge amountToFreePaise={cart.delivery.amountToFreePaise} freeAbovePaise={cart.delivery.freeAbovePaise} />}
        <p className="text-xs text-zinc-500">Delivery for your pincode and any COD fee are confirmed at checkout.</p>
      </>}
    </dl>
  );
}

function QuoteLines({ q }: { q: CheckoutQuote }) {
  const b = q.breakdown;
  const m = q.methods.find((x) => x.code === b.method);
  const row = (label: string, value: string, cls = "") => <div className={`flex justify-between ${cls}`}><dt className="text-zinc-600">{label}</dt><dd className="font-medium">{value}</dd></div>;
  return (
    <>
      <div className="flex justify-between" data-testid="sum-delivery"><dt className="text-zinc-600">Delivery{q.delivery.speed === "EXPRESS" ? " (express)" : ""}</dt><dd className="font-medium">{b.deliveryPaise === 0 ? <span className="text-success">Free</span> : inr(b.deliveryPaise)}</dd></div>
      {b.codFeePaise > 0 && <div data-testid="sum-cod-fee">{row(m?.feeLabel ?? "COD handling fee", inr(b.codFeePaise))}</div>}
      {b.prepaidDiscountPaise > 0 && <div data-testid="sum-prepaid" className="flex justify-between text-success"><dt>Prepaid discount</dt><dd className="font-medium">−{inr(b.prepaidDiscountPaise)}</dd></div>}
      {b.taxPaise > 0 && row("GST", inr(b.taxPaise))}
      <div className="flex justify-between border-t border-zinc-200 pt-3 text-base" data-testid="sum-total"><dt className="font-semibold text-secondary">Total</dt><dd className="font-bold text-secondary">{inr(b.totalPaise)}</dd></div>
      {b.taxIncludedPaise > 0 && <p className="text-right text-xs text-zinc-500">Includes {inr(b.taxIncludedPaise)} GST</p>}
      {b.walletPaise > 0 && <div className="flex justify-between text-success" data-testid="sum-wallet"><dt>{q.wallet?.label ?? "NutroPact Cash"}</dt><dd className="font-medium">−{inr(b.walletPaise)}</dd></div>}
      {(b.dueOnDeliveryPaise > 0 || b.walletPaise > 0) && <>
        <div className="flex justify-between" data-testid="sum-pay-now"><dt className="text-zinc-600">Pay now</dt><dd className="font-semibold">{inr(b.payNowPaise)}</dd></div>
        <div className="flex justify-between" data-testid="sum-due"><dt className="text-zinc-600">Pay on delivery</dt><dd className="font-semibold">{inr(b.dueOnDeliveryPaise)}</dd></div>
      </>}
      {q.delivery.freeAbovePaise ? <FreeDeliveryNudge amountToFreePaise={q.delivery.amountToFreePaise} freeAbovePaise={q.delivery.freeAbovePaise} /> : null}
    </>
  );
}

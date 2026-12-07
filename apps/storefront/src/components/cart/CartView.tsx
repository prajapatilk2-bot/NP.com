"use client";

import { AdSlot } from "@/components/ads/AdSlot";
import Link from "next/link";
import { ShoppingBag } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { useCart } from "@/context/CartContext";
import { useToast } from "@/context/ToastContext";
import { ProductRecommendations } from "@/components/recommendations/ProductRecommendations";
import { CartBundleLine } from "./CartBundleLine";
import { CartItem } from "./CartItem";
import { CartSummary } from "./CartSummary";

export function CartView() {
  const { cart, isLoading, applyCoupon, removeCoupon } = useCart();
  const { addToast } = useToast();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true);
    const r = await applyCoupon(code.trim().toUpperCase());
    setBusy(false);
    if (r.error) addToast(r.error.message, "error"); else { addToast("Coupon applied", "success"); setCode(""); }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <h1 className="mb-6 font-display text-3xl font-extrabold text-secondary">Your Cart</h1>
      {isLoading ? <Skeleton className="h-48 w-full rounded-2xl" /> : !cart || (cart.items.length === 0 && !(cart.bundles?.length)) ? (
        <EmptyState icon={ShoppingBag} heading="Your cart is empty" subtext="Looks like you haven't added anything yet." cta={{ label: "Start shopping", href: "/products" }} />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
          <ul className="space-y-6 divide-y divide-zinc-100 [&>li]:pt-6 first:[&>li]:pt-0">{cart.items.map((i) => <CartItem key={i.id} item={i} />)}{(cart.bundles ?? []).map((b) => <CartBundleLine key={b.id} line={b} />)}</ul>
          <aside className="card h-fit space-y-5 p-5">
            <h2 className="font-display text-lg font-bold text-secondary">Order summary</h2>
            <form onSubmit={submit} className="flex items-end gap-2">
              <Input label="Coupon code" value={code} onChange={(e) => setCode(e.target.value)} disabled={busy} className="uppercase" />
              <Button type="submit" variant="outline" loading={busy} disabled={!code.trim()}>Apply</Button>
            </form>
            {cart.appliedCoupon && <p className="flex items-center justify-between text-sm text-success">Applied: {cart.appliedCoupon.code}<button type="button" onClick={() => void removeCoupon()} className="text-xs text-zinc-500 underline">Remove</button></p>}
            {cart.couponMessage && !cart.appliedCoupon && <p className="text-sm text-warning">{cart.couponMessage}</p>}
            <AdSlot placement="cart" maxAds={1} cartValue={Number(cart.subtotal)} />
            <CartSummary cart={cart} />
            {cart.hasUnavailableItems && <p className="text-sm text-error">Remove unavailable items to continue.</p>}
            <Button asChild size="lg" className="w-full" disabled={cart.hasUnavailableItems}><Link href="/checkout">Proceed to checkout</Link></Button>
          </aside>
        </div>
      )}
      {cart && cart.items.length > 0 && <ProductRecommendations title="Complete Your Order" endpoint="/cart/recommendations" productIds={cart.items.map((i) => i.productId)} sourceContext="cart" />}
    </div>
  );
}

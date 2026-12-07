"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import { ShoppingBag, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useCart } from "@/context/CartContext";
import { CartBundleLine } from "./CartBundleLine";
import { CartItem } from "./CartItem";
import { CartSummary } from "./CartSummary";

export function CartDrawer() {
  const { cart, drawerOpen, setDrawerOpen, isLoading, itemCount } = useCart();
  const close = () => setDrawerOpen(false);
  const empty = !cart || (cart.items.length === 0 && !(cart.bundles?.length));

  return (
    <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=open]:animate-in data-[state=open]:fade-in" />
        <Dialog.Content className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col bg-white shadow-2xl focus:outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-right">
          <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-4">
            <Dialog.Title className="font-display text-lg font-bold text-secondary">Your Cart {itemCount > 0 && <span className="text-zinc-400">({itemCount})</span>}</Dialog.Title>
            <Dialog.Description className="sr-only">Items in your shopping cart</Dialog.Description>
            <Dialog.Close aria-label="Close cart" className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100"><X className="h-5 w-5" /></Dialog.Close>
          </div>
          {isLoading ? (
            <div className="space-y-4 p-5">{[0, 1].map((i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}</div>
          ) : empty ? (
            <div className="flex-1"><EmptyState icon={ShoppingBag} heading="Your cart is empty" subtext="Add some products to get started." cta={{ label: "Continue shopping", href: "/products" }} /></div>
          ) : (
            <>
              <ul className="flex-1 space-y-5 overflow-y-auto p-5">{cart.items.map((i) => <CartItem key={i.id} item={i} compact onNavigate={close} />)}{(cart.bundles ?? []).map((b) => <CartBundleLine key={b.id} line={b} compact onNavigate={close} />)}</ul>
              <div className="space-y-4 border-t border-zinc-100 p-5">
                <CartSummary cart={cart} />
                <Button asChild size="lg" className="w-full" disabled={cart.hasUnavailableItems}><Link href="/checkout" onClick={close}>Checkout</Link></Button>
                <Button asChild variant="outline" className="w-full"><Link href="/cart" onClick={close}>View cart</Link></Button>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

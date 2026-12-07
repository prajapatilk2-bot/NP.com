"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as cartApi from "@/lib/api/cart";
import { GUEST_TOKEN_KEY, type ApiResult } from "@/lib/api/client";
import { useAdPixels } from "@/hooks/useAdPixels";
import { track } from "@/lib/analytics";
import type { CartSummary } from "@/types/api";
import { useAuth } from "./AuthContext";
import { useToast } from "./ToastContext";

interface CartContextValue {
  cart: CartSummary | null;
  itemCount: number;
  isLoading: boolean;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  addItem: (variantId: string, quantity: number, meta?: { productId?: string; openDrawer?: boolean }) => Promise<boolean>;
  removeItem: (itemId: string) => Promise<boolean>;
  addBundle: (bundleId: string, quantity?: number) => Promise<boolean>;
  updateBundleQty: (lineId: string, quantity: number) => Promise<boolean>;
  removeBundle: (lineId: string) => Promise<boolean>;
  updateQty: (itemId: string, quantity: number) => Promise<boolean>;
  applyCoupon: (code: string) => Promise<ApiResult<CartSummary>>;
  removeCoupon: () => Promise<void>;
  clearCart: () => Promise<void>;
  refresh: () => Promise<void>;
}

const CartContext = createContext<CartContextValue | null>(null);

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside <CartProvider>");
  return ctx;
}

const storeGuestToken = (cart: CartSummary | null) => {
  if (cart?.guestToken) window.localStorage.setItem(GUEST_TOKEN_KEY, cart.guestToken);
};

export function CartProvider({ children }: { children: ReactNode }) {
  const pixels = useAdPixels();
  const { user, isLoading: authLoading } = useAuth();
  const { addToast } = useToast();
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const lastUserId = useRef<string | null>(null);

  const apply = useCallback((r: ApiResult<CartSummary>, errorPrefix?: string): boolean => {
    if (r.data) {
      storeGuestToken(r.data);
      setCart(r.data);
      return true;
    }
    if (errorPrefix !== undefined) addToast(r.error.message || errorPrefix, "error");
    return false;
  }, [addToast]);

  const refresh = useCallback(async () => {
    const r = await cartApi.getCart();
    if (r.data) {
      storeGuestToken(r.data);
      setCart(r.data);
    }
    setIsLoading(false);
  }, []);

  // Load the cart once auth is settled; when a user logs in, merge any guest cart first.
  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    (async () => {
      const uid = user?.id ?? null;
      const guest = window.localStorage.getItem(GUEST_TOKEN_KEY);
      if (uid && guest && lastUserId.current !== uid) {
        const merged = await cartApi.mergeCart(guest); // never blocks login: failure just leaves the guest cart behind
        if (merged.data) window.localStorage.removeItem(GUEST_TOKEN_KEY);
        if (!cancelled && merged.data) {
          setCart(merged.data);
          setIsLoading(false);
          lastUserId.current = uid;
          return;
        }
      }
      if (!uid && lastUserId.current) {
        window.localStorage.removeItem(GUEST_TOKEN_KEY); // logged out: start with a clean guest cart
        setCart(null);
      }
      lastUserId.current = uid;
      if (!cancelled) await refresh();
    })();
    return () => {
      cancelled = true;
    };
  }, [authLoading, user?.id, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const addItem = useCallback<CartContextValue["addItem"]>(async (variantId, quantity, meta) => {
    const r = await cartApi.addItem(variantId, quantity);
    const done = apply(r, "Could not add to cart");
    if (done) {
      const line = r.data?.items.find((i) => i.variantId === variantId);
      const productId = meta?.productId ?? line?.productId;
      const price = line?.unitPrice;
      const eventId = track("ADD_TO_CART", { productId, variantId, quantity, ...(price != null ? { price } : {}) });
      if (productId) pixels.addToCart({ productId, price, quantity, eventId });
      if (meta?.openDrawer !== false) setDrawerOpen(true);
    }
    return done;
  }, [apply, pixels]);

  const removeItem = useCallback<CartContextValue["removeItem"]>(async (itemId) => {
    const item = cart?.items.find((i) => i.id === itemId);
    const done = apply(await cartApi.removeItem(itemId), "Could not remove item");
    if (done) track("REMOVE_FROM_CART", { productId: item?.productId, variantId: item?.variantId });
    return done;
  }, [apply, cart]);

  const updateQty = useCallback<CartContextValue["updateQty"]>(async (itemId, quantity) => {
    if (quantity < 1) return removeItem(itemId);
    return apply(await cartApi.updateItem(itemId, quantity), "Could not update quantity");
  }, [apply, removeItem]);

  const addBundle = useCallback<CartContextValue["addBundle"]>(async (bundleId, quantity = 1) => {
    const done = apply(await cartApi.addBundle(bundleId, quantity), "Could not add bundle to cart");
    if (done) { track("ADD_TO_CART", { bundleId, quantity }); setDrawerOpen(true); }
    return done;
  }, [apply]);
  const updateBundleQty = useCallback<CartContextValue["updateBundleQty"]>(async (lineId, quantity) => {
    if (quantity < 1) return apply(await cartApi.removeBundle(lineId), "Could not remove bundle");
    return apply(await cartApi.updateBundle(lineId, quantity), "Could not update quantity");
  }, [apply]);
  const removeBundle = useCallback<CartContextValue["removeBundle"]>(async (lineId) => apply(await cartApi.removeBundle(lineId), "Could not remove bundle"), [apply]);

  const applyCoupon = useCallback<CartContextValue["applyCoupon"]>(async (code) => {
    const r = await cartApi.applyCoupon(code);
    if (r.data) apply(r);
    return r;
  }, [apply]);

  const removeCoupon = useCallback(async () => {
    apply(await cartApi.removeCoupon(), "Could not remove coupon");
  }, [apply]);

  const clearCart = useCallback(async () => {
    apply(await cartApi.clearCart(), "Could not clear cart");
  }, [apply]);

  const value = useMemo<CartContextValue>(() => ({
    cart, itemCount: cart?.itemCount ?? 0, isLoading, drawerOpen, setDrawerOpen,
    addItem, removeItem, addBundle, updateBundleQty, removeBundle, updateQty, applyCoupon, removeCoupon, clearCart, refresh,
  }), [cart, isLoading, drawerOpen, addItem, removeItem, addBundle, updateBundleQty, removeBundle, updateQty, applyCoupon, removeCoupon, clearCart, refresh]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

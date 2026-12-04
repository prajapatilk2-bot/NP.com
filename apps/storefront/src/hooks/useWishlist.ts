"use client";

import useSWR from "swr";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { track } from "@/lib/analytics";
import { addToWishlist, getWishlist, removeFromWishlist } from "@/lib/api/customers";
import type { WishlistEntry } from "@/types/api";

/** Wishlist for the signed-in customer (SWR-deduped across all cards). Guests get a "sign in" prompt instead. */
export function useWishlist() {
  const { user } = useAuth();
  const { addToast } = useToast();
  const { data, mutate, isLoading } = useSWR<WishlistEntry[]>(user ? "wishlist" : null, async () => (await getWishlist()).data ?? [], { revalidateOnFocus: false });
  const ids = new Set((data ?? []).map((w) => w.productId));

  const toggle = async (productId: string): Promise<void> => {
    if (!user) {
      addToast("Sign in to save items to your wishlist", "info");
      return;
    }
    const has = ids.has(productId);
    const r = has ? await removeFromWishlist(productId) : await addToWishlist(productId);
    if (r.error) {
      addToast(r.error.message, "error");
      return;
    }
    track(has ? "WISHLIST_REMOVE" : "WISHLIST_ADD", { productId });
    await mutate();
  };

  return { items: data ?? [], has: (id: string) => ids.has(id), toggle, isLoading, signedIn: !!user, mutate };
}

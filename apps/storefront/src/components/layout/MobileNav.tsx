"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import { X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { SITE_NAME } from "@/lib/site";
import type { Category } from "@/types/api";

/** Full-screen mobile drawer. */
export function MobileNav({ open, onOpenChange, categories }: { open: boolean; onOpenChange: (o: boolean) => void; categories: Category[] }) {
  const { user } = useAuth();
  const close = () => onOpenChange(false);
  const link = "block py-3 text-lg font-semibold text-secondary hover:text-primary";
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Content className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-white text-secondary focus:outline-none">
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-zinc-100 px-4">
            <Dialog.Title className="font-display text-xl font-extrabold">{SITE_NAME}</Dialog.Title>
            <Dialog.Description className="sr-only">Site navigation</Dialog.Description>
            <Dialog.Close aria-label="Close menu" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-zinc-100"><X className="h-6 w-6" /></Dialog.Close>
          </div>
          <nav className="flex-1 px-6 py-4" aria-label="Mobile">
            <Link href="/products" onClick={close} className={link}>All Products</Link>
            {categories.map((c) => (
              <div key={c.id} className="border-t border-zinc-100">
                <Link href={`/category/${c.slug}`} onClick={close} className={link}>{c.name}</Link>
                {(c.children ?? []).length > 0 && (
                  <ul className="mb-2 ml-3 space-y-1 border-l border-zinc-200 pl-4">
                    {c.children!.map((ch) => <li key={ch.id}><Link href={`/category/${ch.slug}`} onClick={close} className="block py-1.5 text-zinc-600 hover:text-primary">{ch.name}</Link></li>)}
                  </ul>
                )}
              </div>
            ))}
            <div className="mt-2 border-t border-zinc-100 pt-2">
              <Link href="/products?sort=newest" onClick={close} className={link}>New Arrivals</Link>
              <Link href="/track-order" onClick={close} className={link}>Track Order</Link>
              <Link href="/account/wishlist" onClick={close} className={link}>Wishlist</Link>
              <Link href={user ? "/account/dashboard" : "/account/login"} onClick={close} className={link}>{user ? "My Account" : "Sign in / Register"}</Link>
            </div>
          </nav>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

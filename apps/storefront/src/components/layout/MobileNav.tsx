"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import { X, Home, ShoppingCart, User, Search, Phone } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { SITE_NAME } from "@/lib/site";
import { cfg, navItems, safeHref } from "@/lib/nav";
import type { Category, NavMenu } from "@/types/api";
import { NavLink } from "./NavLink";

/** Full-screen mobile drawer with persistent bottom bar. */
export function MobileNav({ open, onOpenChange, categories, menu }: { open: boolean; onOpenChange: (o: boolean) => void; categories: Category[]; menu?: NavMenu | null }) {
  const { user } = useAuth();
  const { itemCount, setDrawerOpen } = useCart();
  const close = () => onOpenChange(false);
  const items = navItems(menu);
  const b = cfg(menu)?.banner;
  const bb = cfg(menu)?.bottomBar;
  const bannerSrc = b?.enabled && typeof b.imageUrl === "string" && /^(https?:\/\/|\/)/i.test(b.imageUrl.trim()) ? b.imageUrl.trim() : undefined;
  const bannerHref = safeHref(b?.href);
  const link = "block py-3 text-lg font-semibold text-secondary hover:text-primary";
  const waNum = process.env.NEXT_PUBLIC_STOREFRONT_URL ? undefined : undefined; // WhatsApp from settings would come via settings prop; keep icon only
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
            {bannerSrc && (() => {
              // eslint-disable-next-line @next/next/no-img-element
              const img = <img src={bannerSrc} alt={typeof b?.alt === "string" ? b.alt : ""} className="mb-3 w-full rounded-xl object-cover" loading="lazy" />;
              return bannerHref ? <Link href={bannerHref} onClick={close} className="block">{img}</Link> : img;
            })()}
            {items.length > 0 && items.map((it) => (
              <div key={it.label + it.href} className="border-b border-zinc-100">
                <NavLink item={it} onClick={close} className={link} />
                {it.children.length > 0 && (
                  <ul className="mb-2 ml-3 space-y-1 border-l border-zinc-200 pl-4">
                    {it.children.map((ch) => <li key={ch.label + ch.href}><NavLink item={ch} onClick={close} className="block py-1.5 text-zinc-600 hover:text-primary" /></li>)}
                  </ul>
                )}
              </div>
            ))}
            <Link href="/products" onClick={close} className={link}>All Products</Link>
            {categories.map((c) => (
              <div key={c.id} className="border-t border-zinc-100">
                <Link href={`/shop/${c.slug}`} onClick={close} className={link}>{c.name}</Link>
                {(c.children ?? []).length > 0 && (
                  <ul className="mb-2 ml-3 space-y-1 border-l border-zinc-200 pl-4">
                    {c.children!.map((ch) => <li key={ch.id}><Link href={`/shop/${c.slug}/${ch.slug}`} onClick={close} className="block py-1.5 text-zinc-600 hover:text-primary">{ch.name}</Link></li>)}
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
          {/* Persistent bottom bar */}
          {bb?.enabled && bb.items.length > 0 && (
            <div className="flex shrink-0 border-t border-zinc-100 bg-white">
              {bb.items.map((it: { label: string; href: string; icon: string }, i: number) => {
                const href = safeHref(it.href);
                const Icon = it.icon === "home" ? Home : it.icon === "cart" ? ShoppingCart : it.icon === "user" ? User : it.icon === "search" ? Search : it.icon === "phone" ? Phone : Home;
                return (
                  <a key={i} href={href || "#"} onClick={close} className="flex-1 flex flex-col items-center justify-center py-2 text-xs font-medium text-zinc-500 hover:text-primary hover:bg-zinc-50 border-r border-zinc-100 last:border-r-0">
                    <Icon className="h-5 w-5 mb-1" />
                    {it.label}
                  </a>
                );
              })}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

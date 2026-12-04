"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, Heart, Menu, Search, ShoppingBag, User, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { cn } from "@/lib/cn";
import { SITE_NAME } from "@/lib/site";
import type { Category } from "@/types/api";
import { MobileNav } from "./MobileNav";

/** Sticky header: transparent over the home hero, solid white after scroll / on other pages. */
export function Header({ categories }: { categories: Category[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const { itemCount, setDrawerOpen } = useCart();
  const { user } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [mega, setMega] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [q, setQ] = useState("");

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => { setMega(false); setMobileOpen(false); setSearchOpen(false); }, [pathname]);

  const transparent = pathname === "/" && !scrolled && !mega && !mobileOpen;
  const roots = categories.filter((c) => !c.parentId);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    if (term) router.push(`/search?q=${encodeURIComponent(term)}`);
  };

  const iconBtn = "relative flex h-10 w-10 items-center justify-center rounded-full hover:bg-black/5";

  return (
    <header className={cn("sticky top-0 z-40 transition-colors duration-200", transparent ? "bg-transparent text-white" : "bg-white text-secondary shadow-sm")}>
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6">
        <button type="button" aria-label="Open menu" className={cn(iconBtn, "lg:hidden")} onClick={() => setMobileOpen(true)}><Menu className="h-6 w-6" /></button>
        <Link href="/" className="font-display text-xl font-extrabold tracking-tight">{SITE_NAME.slice(0, 5)}<span className="text-primary">{SITE_NAME.slice(5)}</span></Link>

        <nav className="ml-6 hidden items-center gap-1 lg:flex" aria-label="Primary">
          <div className="relative" onMouseEnter={() => setMega(true)} onMouseLeave={() => setMega(false)}>
            <Link href="/products" className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-semibold hover:text-primary" onFocus={() => setMega(true)}>Shop <ChevronDown className="h-4 w-4" /></Link>
            {mega && roots.length > 0 && (
              <div className="absolute left-0 top-full w-[36rem] pt-2">
                <div className="grid grid-cols-2 gap-6 rounded-2xl bg-white p-6 text-secondary shadow-xl ring-1 ring-zinc-100">
                  {roots.map((c) => (
                    <div key={c.id}>
                      <Link href={`/category/${c.slug}`} className="font-display font-bold hover:text-primary">{c.name}</Link>
                      <ul className="mt-2 space-y-1">
                        {(c.children ?? []).map((ch) => <li key={ch.id}><Link href={`/category/${ch.slug}`} className="text-sm text-zinc-600 hover:text-primary">{ch.name}</Link></li>)}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <Link href="/products?sort=newest" className="rounded-lg px-3 py-2 text-sm font-semibold hover:text-primary">New Arrivals</Link>
          <Link href="/track-order" className="rounded-lg px-3 py-2 text-sm font-semibold hover:text-primary">Track Order</Link>
        </nav>

        <form onSubmit={submit} role="search" className="ml-auto hidden max-w-xs flex-1 md:block">
          <label className="sr-only" htmlFor="site-search">Search products</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input id="site-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products…" className="h-10 w-full rounded-full border border-zinc-200 bg-white pl-9 pr-4 text-sm text-secondary placeholder:text-zinc-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20" />
          </div>
        </form>

        <div className="ml-auto flex items-center gap-1 md:ml-2">
          <button type="button" aria-label="Search" className={cn(iconBtn, "md:hidden")} onClick={() => setSearchOpen((s) => !s)}>{searchOpen ? <X className="h-5 w-5" /> : <Search className="h-5 w-5" />}</button>
          <Link href="/account/wishlist" aria-label="Wishlist" className={cn(iconBtn, "hidden sm:flex")}><Heart className="h-5 w-5" /></Link>
          <Link href={user ? "/account/dashboard" : "/account/login"} aria-label={user ? "My account" : "Sign in"} className={iconBtn}><User className="h-5 w-5" /></Link>
          <button type="button" aria-label={`Open cart, ${itemCount} items`} className={iconBtn} onClick={() => setDrawerOpen(true)}>
            <ShoppingBag className="h-5 w-5" />
            {itemCount > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-white">{itemCount > 99 ? "99+" : itemCount}</span>}
          </button>
        </div>
      </div>
      {searchOpen && (
        <form onSubmit={submit} role="search" className="border-t border-zinc-100 bg-white p-3 md:hidden">
          <input autoFocus aria-label="Search products" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products…" className="h-11 w-full rounded-full border border-zinc-200 px-4 text-sm text-secondary focus:border-primary focus:outline-none" />
        </form>
      )}
      <MobileNav open={mobileOpen} onOpenChange={setMobileOpen} categories={roots} />
    </header>
  );
}

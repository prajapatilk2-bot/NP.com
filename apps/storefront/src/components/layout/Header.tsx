"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, Heart, Menu, Search, ShoppingBag, User, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/context/AuthContext";
import { useCart } from "@/context/CartContext";
import { cn } from "@/lib/cn";
import type { PublicSettings } from "@/lib/api/public-settings";
import { safeImageUrl } from "@/lib/brand";
import { SITE_NAME } from "@/lib/site";
import { cfg, navItems } from "@/lib/nav";
import type { Category, NavMenu } from "@/types/api";
import { NavLink } from "./NavLink";
import { MobileNav } from "./MobileNav";

/** Sticky header: transparent over the home hero, solid white after scroll / on other pages. */
export function Header({ settings, categories, menu, mobileMenu }: { settings: PublicSettings; categories: Category[]; menu?: NavMenu | null; mobileMenu?: NavMenu | null }) {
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
  const storeName = settings["store.name"] || SITE_NAME;
  const logoUrl = safeImageUrl(settings["store.logo_url"]);
  const activeLogo = (transparent && safeImageUrl(settings["brand.logo_dark_url"])) || logoUrl; // the dark-variant logo sits on the transparent hero
  const roots = categories.filter((c) => !c.parentId);
  const cmsItems = navItems(menu);
  const cta = cfg(menu)?.cta;
  const ctaHref = cta?.enabled && typeof cta.label === "string" && cta.label.trim() ? navItems({ items: [{ label: cta.label, href: cta.href }] } as NavMenu)[0] : undefined;
  const ctaCls = cta?.style === "outline" ? "border border-primary text-primary hover:bg-primary/10" : cta?.style === "ghost" ? "text-primary hover:bg-primary/10" : "bg-primary text-white hover:opacity-90";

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
        <Link href="/" aria-label={storeName}>
          {activeLogo ? (
            <Image src={activeLogo} alt={storeName} width={140} height={40} className="h-10 w-auto object-contain" priority />
          ) : (
            <span className="font-display text-xl font-extrabold tracking-tight">{storeName.slice(0, 5)}<span className="text-primary">{storeName.slice(5)}</span></span>
          )}
        </Link>

        <nav className="ml-6 hidden items-center gap-1 lg:flex" aria-label="Primary">
          {cmsItems.length > 0 ? cmsItems.map((it) => {
            const mm = cfg(menu)?.megaMenu;
            const isMegaRoot = mm?.enabled && it.children.length > 0;
            return (
              <div key={it.label + it.href} className="group relative">
                <NavLink item={it} className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-semibold hover:text-primary" />
                {isMegaRoot && (
                  <div className="invisible absolute left-0 top-full z-10 pt-2 opacity-0 transition group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
                    <div className={`rounded-2xl bg-white p-4 text-secondary shadow-xl ring-1 ring-zinc-100 grid grid-cols-${Math.min(mm.columns, 4)} gap-6`}>
                      {it.children.map((ch) => (
                        <div key={ch.label + ch.href}>
                          {ch.label && <div className="font-semibold text-zinc-800 mb-2">{ch.label}</div>}
                          <ul className="space-y-1">
                            {ch.children.map((gc) => (
                              <li key={gc.label + gc.href}><NavLink item={gc} className="block rounded-lg px-2 py-1.5 text-sm hover:bg-zinc-50 hover:text-primary" /></li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {!isMegaRoot && it.children.length > 0 && (
                  <div className="invisible absolute left-0 top-full z-10 min-w-[12rem] pt-2 opacity-0 transition group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
                    <ul className="rounded-xl bg-white p-2 text-secondary shadow-xl ring-1 ring-zinc-100">
                      {it.children.map((ch) => <li key={ch.label + ch.href}><NavLink item={ch} className="block rounded-lg px-3 py-2 text-sm hover:bg-zinc-50 hover:text-primary" /></li>)}
                    </ul>
                  </div>
                )}
              </div>
            );
          }) : (
          <>
            <div className="relative" onMouseEnter={() => setMega(true)} onMouseLeave={() => setMega(false)}>
              <Link href="/products" className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-semibold hover:text-primary" onFocus={() => setMega(true)}>Shop <ChevronDown className="h-4 w-4" /></Link>
              {mega && roots.length > 0 && (
                <div className="absolute left-0 top-full w-[36rem] pt-2">
                  <div className="grid grid-cols-2 gap-6 rounded-2xl bg-white p-6 text-secondary shadow-xl ring-1 ring-zinc-100">
                    {roots.map((c) => (
                      <div key={c.id}>
                        <Link href={`/shop/${c.slug}`} className="font-display font-bold hover:text-primary">{c.name}</Link>
                        <ul className="mt-2 space-y-1">
                          {(c.children ?? []).map((ch) => <li key={ch.id}><Link href={`/shop/${c.slug}/${ch.slug}`} className="text-sm text-zinc-600 hover:text-primary">{ch.name}</Link></li>)}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <Link href="/products?sort=newest" className="rounded-lg px-3 py-2 text-sm font-semibold hover:text-primary">New Arrivals</Link>
            <Link href="/track-order" className="rounded-lg px-3 py-2 text-sm font-semibold hover:text-primary">Track Order</Link>
          </>
        )}
        </nav>

        <form onSubmit={submit} role="search" className="ml-auto hidden max-w-xs flex-1 md:block">
          <label className="sr-only" htmlFor="site-search">Search products</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input id="site-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products…" className="h-10 w-full rounded-full border border-zinc-200 bg-white pl-9 pr-4 text-sm text-secondary placeholder:text-zinc-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20" />
          </div>
        </form>

        <div className="ml-auto flex items-center gap-1 md:ml-2">
          {ctaHref && <NavLink item={ctaHref} className={cn("mr-1 hidden rounded-full px-4 py-2 text-sm font-semibold transition lg:inline-block", ctaCls)}>{ctaHref.label}</NavLink>}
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
      <MobileNav open={mobileOpen} onOpenChange={setMobileOpen} categories={roots} menu={mobileMenu} />
    </header>
  );
}

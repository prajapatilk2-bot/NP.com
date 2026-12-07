"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

const TABS = [
  { href: "/promotions/coupons", label: "Coupons" }, { href: "/promotions/flash-sales", label: "Flash Sales" }, { href: "/promotions/bogo", label: "BOGO" },
  { href: "/promotions/bundles", label: "Bundles" }, { href: "/promotions/auto-discounts", label: "Auto-Discounts" },
];

/** Section nav shown on every Promotions page. */
export function PromotionsNav() {
  const path = usePathname();
  return (
    <nav aria-label="Promotions" className="mb-6 flex gap-1 overflow-x-auto border-b border-zinc-200">
      {TABS.map((t) => {
        const on = path === t.href || path.startsWith(`${t.href}/`);
        return <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined} className={cn("whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors", on ? "border-primary text-primary" : "border-transparent text-zinc-500 hover:text-secondary")}>{t.label}</Link>;
      })}
    </nav>
  );
}

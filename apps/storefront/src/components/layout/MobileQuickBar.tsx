"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { safeHref } from "@/lib/nav";
import type { NavMenu } from "@/types/api";

/** Fixed bottom bar (mobile only) driven by CMS `mobile.config.quickLinks`. Renders nothing without data. */
export function MobileQuickBar({ menu }: { menu?: NavMenu | null }) {
  const pathname = usePathname();
  const raw = (menu?.config as { quickLinks?: { icon?: string; label?: string; href?: string }[] } | undefined)?.quickLinks;
  const links = (Array.isArray(raw) ? raw : []).slice(0, 5).map((l) => ({ icon: l?.icon, label: l?.label?.trim(), href: safeHref(l?.href) })).filter((l): l is { icon: string | undefined; label: string; href: string } => !!l.label && !!l.href);
  if (links.length === 0) return null;
  return (
    <nav aria-label="Quick links" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-zinc-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
      {links.map((l) => (
        <Link key={l.label + l.href} href={l.href} className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${pathname === l.href ? "text-primary" : "text-zinc-600"}`}>
          <span aria-hidden className="text-lg leading-none">{l.icon || "•"}</span>{l.label}
        </Link>
      ))}
    </nav>
  );
}

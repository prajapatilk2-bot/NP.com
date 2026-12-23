"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import useSWR from "swr";
import { getWallet } from "@/lib/api/wallet";
import { Spinner } from "@/components/ui/Spinner";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/cn";

const NAV = [
  { href: "/account/dashboard", label: "Dashboard" },
  { href: "/account/orders", label: "Orders" },
  { href: "/account/addresses", label: "Addresses" },
  { href: "/account/wishlist", label: "Wishlist" },
];

export function AccountShell({ children }: { children: ReactNode }) {
  const { user, isLoading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  // The Wallet link only exists while NutroPact Cash is switched on.
  const { data: wallet } = useSWR(user ? "wallet-nav" : null, async () => (await getWallet()).data ?? null, { revalidateOnFocus: false });
  const nav = wallet?.enabled ? [...NAV, { href: "/account/wallet", label: wallet.label }] : NAV;
  useEffect(() => {
    if (!isLoading && !user) router.replace(`/account/login?next=${encodeURIComponent(pathname)}`);
  }, [isLoading, user, pathname, router]);

  if (isLoading || !user) return <div className="flex justify-center py-24"><Spinner /></div>;
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="grid gap-8 md:grid-cols-[14rem_1fr]">
        <nav aria-label="Account" className="flex gap-2 overflow-x-auto md:flex-col md:overflow-visible">
          {nav.map((n) => <Link key={n.href} href={n.href} className={cn("shrink-0 rounded-xl px-4 py-2.5 text-sm font-semibold", pathname.startsWith(n.href) ? "bg-primary/10 text-primary" : "text-zinc-600 hover:bg-zinc-100")}>{n.label}</Link>)}
          <button type="button" onClick={async () => { await logout(); router.replace("/"); }} className="shrink-0 rounded-xl px-4 py-2.5 text-left text-sm font-semibold text-zinc-600 hover:bg-zinc-100">Sign out</button>
        </nav>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}

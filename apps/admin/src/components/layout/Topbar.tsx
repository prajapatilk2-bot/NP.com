"use client";

import { Bell, Eye, Menu } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { apiFetch } from "@/lib/api/client";
import { TITLES } from "./Sidebar";

export function Topbar({ onMenu }: { onMenu: () => void }) {
  const pathname = usePathname();
  const { admin } = useAuth();
  const { addToast } = useToast();
  const [previewing, setPreviewing] = useState(false);
  async function handlePreview() {
    setPreviewing(true);
    const win = window.open("", "_blank"); // opened synchronously so the popup blocker allows it
    const r = await apiFetch<{ token: string }>("/admin/staff-preview-token", { method: "POST" });
    setPreviewing(false);
    if (r.error) { win?.close(); addToast(r.error.message, "error"); return; }
    const storefront = (process.env.NEXT_PUBLIC_STOREFRONT_URL ?? "https://nutropact.com").replace(/\/$/, "");
    const url = `${storefront}/api/staff-preview?token=${encodeURIComponent(r.data.token)}`;
    if (win) win.location.href = url; else window.open(url, "_blank");
  }
  const title = [...TITLES].sort((a, b) => b[0].length - a[0].length).find(([href]) => pathname === href || pathname.startsWith(`${href}/`))?.[1] ?? "Admin";
  const initials = admin ? `${admin.firstName[0] ?? ""}${admin.lastName[0] ?? ""}`.toUpperCase() : "";
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-zinc-200 bg-white px-4 sm:px-6">
      <button type="button" aria-label="Open menu" className="rounded-lg p-2 hover:bg-zinc-100 md:hidden" onClick={onMenu}><Menu className="h-5 w-5" /></button>
      <h2 className="font-display text-lg font-bold text-secondary">{title}</h2>
      <div className="ml-auto flex items-center gap-3">
        <button type="button" onClick={handlePreview} disabled={previewing} className="flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm font-medium text-secondary hover:bg-zinc-100 disabled:opacity-60"><Eye className="h-4 w-4" aria-hidden />Preview Storefront</button>
        {/* Placeholder: notifications are not built yet. */}
        <button type="button" aria-label="Notifications (0)" className="relative rounded-full p-2 hover:bg-zinc-100"><Bell className="h-5 w-5" /><span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-zinc-300 px-1 text-[10px] font-bold text-white">0</span></button>
        <div className="hidden text-right sm:block"><p className="text-sm font-semibold leading-tight text-secondary">{admin?.firstName} {admin?.lastName}</p><p className="text-xs text-zinc-500">{admin?.email}</p></div>
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-sm font-bold text-white" aria-hidden>{initials}</span>
      </div>
    </header>
  );
}

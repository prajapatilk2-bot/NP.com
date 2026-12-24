"use client";

import { Activity, BarChart3, CreditCard, Gauge, Gift, GitMerge, Megaphone, Library, Plug, Boxes, FileText, FolderTree, Image as ImageIcon, LayoutDashboard, LogOut, Menu, MessageCircle, MessageSquareQuote, Package, Radio, ScrollText, Settings, ShieldCheck, ShoppingCart, Search, Sparkles, Tag, TrendingUp, Target, Users, Warehouse, Truck, PackageCheck, AlertTriangle, RotateCcw, Phone, MapPin, Workflow, X, Star, PenLine, Moon, Bell, UserCog, Wallet, Mail, Crown } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import useSWR from "swr";
import { listReviews } from "@/lib/api/marketing";
import { getTestimonialStats } from "@/lib/api/testimonials";
import { getCriticalCount } from "@/lib/api/security";
import { RequireRole } from "@/components/RequireRole";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/cn";
import { WRITE_ROLES } from "@/hooks/useAdminRole";
import type { AdminRole } from "@/types/api";

interface NavItem { href: string; label: string; icon: typeof Package; roles?: AdminRole[] }
const ADMINS: AdminRole[] = ["SUPER_ADMIN", "ADMIN"];
const WRITERS: AdminRole[] = ["SUPER_ADMIN", "ADMIN", "MANAGER"]; // the advertising API requires admin-write
export const NAV: { group: string; items: NavItem[] }[] = [
  { group: "Overview", items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }, { href: "/visitors", label: "Visitors", icon: Activity }] },
  { group: "Commerce", items: [
    { href: "/products", label: "Products", icon: Package }, { href: "/reviews", label: "Reviews", icon: Star }, { href: "/categories", label: "Categories", icon: FolderTree },
    { href: "/inventory", label: "Inventory", icon: Warehouse }, { href: "/orders", label: "Orders", icon: ShoppingCart },
    { href: "/customers", label: "Customers", icon: Users }, { href: "/promotions", label: "Promotions", icon: Tag },
  ] },
  { group: "Shipping", items: [
    { href: "/shipping", label: "Overview", icon: Truck }, { href: "/shipping/verification", label: "Verification", icon: PackageCheck, roles: WRITERS },
    { href: "/shipping/active", label: "Active Shipments", icon: Truck }, { href: "/shipping/ndr", label: "NDR", icon: AlertTriangle },
    { href: "/shipping/rto", label: "RTO", icon: RotateCcw }, { href: "/shipping/unconfirmed", label: "Unconfirmed COD", icon: Phone },
    { href: "/shipping/packaging", label: "Packaging", icon: Boxes }, { href: "/shipping/zones", label: "Delivery Zones", icon: MapPin },
    { href: "/shipping/providers", label: "Providers", icon: Plug, roles: ADMINS },
  ] },
  { group: "Audiences", items: [{ href: "/segments", label: "Segments", icon: Target }] },
  { group: "Advertising", items: [
    { href: "/advertising/library", label: "Ad Library", icon: Library, roles: WRITERS }, { href: "/advertising/campaigns", label: "Campaigns", icon: Megaphone, roles: WRITERS },
    { href: "/advertising/attribution", label: "Attribution", icon: GitMerge, roles: WRITERS },
  ] },
  { group: "Personalisation", items: [{ href: "/recommendations", label: "Recommendations", icon: Sparkles, roles: WRITERS }] },
  { group: "Marketing", items: [{ href: "/automation", label: "Automation", icon: Workflow, roles: WRITERS }, { href: "/automation/whatsapp", label: "WhatsApp", icon: MessageCircle, roles: ADMINS }, { href: "/seo", label: "SEO", icon: Search, roles: WRITERS }, { href: "/blog", label: "Blog", icon: PenLine }, { href: "/testimonials", label: "Testimonials", icon: MessageSquareQuote }, { href: "/sleeping-ads", label: "Sleeping Ads", icon: Moon, roles: WRITERS }] },
  { group: "Content", items: [{ href: "/cms/pages", label: "CMS Pages", icon: FileText }, { href: "/cms/banners", label: "Banners", icon: ImageIcon }, { href: "/cms/navigation", label: "Navigation", icon: Menu }, { href: "/cms/contact-messages", label: "Contact Submissions", icon: Mail, roles: WRITE_ROLES }, { href: "/media", label: "Media Library", icon: ImageIcon }] },
  { group: "Memberships", items: [{ href: "/memberships", label: "Plans", icon: Crown }, { href: "/memberships/subscribers", label: "Members", icon: Users }, { href: "/memberships/product-pricing", label: "Product Pricing", icon: Tag }] },
  { group: "Growth", items: [{ href: "/analytics", label: "Analytics", icon: BarChart3 }, { href: "/analytics/live", label: "Live", icon: Radio, roles: WRITERS }, { href: "/analytics/roas", label: "ROAS & ROI", icon: Gauge }, { href: "/analytics/predictive", label: "Predictive", icon: TrendingUp, roles: WRITERS }] },
  { group: "Automations", items: [{ href: "/birthday-automation", label: "Birthday Automation", icon: Gift, roles: WRITERS }, { href: "/product-auth", label: "Auth Codes", icon: ShieldCheck, roles: WRITERS }] },
  { group: "Security", items: [{ href: "/security", label: "Security", icon: Bell, roles: ADMINS }] },
  { group: "Settings", items: [{ href: "/team", label: "Team", icon: UserCog, roles: ADMINS }, { href: "/integrations", label: "Integrations", icon: Plug, roles: ADMINS }, { href: "/settings/payments-delivery", label: "Payments & Delivery", icon: CreditCard, roles: ADMINS }, { href: "/wallet", label: "NutroPact Cash", icon: Wallet }, { href: "/settings", label: "Settings", icon: Settings, roles: ADMINS }, { href: "/audit-logs", label: "Audit Logs", icon: ScrollText, roles: ADMINS }] },
];
export const TITLES: [string, string][] = NAV.flatMap((g) => g.items.map((i) => [i.href, i.label] as [string, string]));

/** Desktop: fixed 240px (icons-only at lg… collapses to icons on tablet). Mobile: slide-in drawer. */
export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const { admin, logout } = useAuth();
  const pending = useSWR(admin ? "sidebar-pending-reviews" : null, async () => (await listReviews({ limit: 1, status: "PENDING" })).data?.pendingCount ?? 0, { refreshInterval: 120_000, revalidateOnFocus: false });
  const pendingTestimonials = useSWR(admin ? "sidebar-pending-testimonials" : null, async () => (await getTestimonialStats()).data?.pending ?? 0, { refreshInterval: 120_000, revalidateOnFocus: false });
  const critical = useSWR(admin ? "sidebar-critical-events" : null, async () => (await getCriticalCount()).data?.count ?? 0, { refreshInterval: 120_000, revalidateOnFocus: false });
  useEffect(onClose, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = (href: string) => (href === "/automation" ? pathname === href || pathname.startsWith("/automation/workflows") : false) || pathname === href || (href !== "/dashboard" && href !== "/shipping" && href !== "/settings" && pathname.startsWith(`${href}/`) && !(href === "/analytics" && (pathname.startsWith("/analytics/predictive") || pathname.startsWith("/analytics/roas") || pathname.startsWith("/analytics/live")))) || (href === "/cms/pages" && false);
  const initials = admin ? `${admin.firstName[0] ?? ""}${admin.lastName[0] ?? ""}`.toUpperCase() : "";

  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={onClose} aria-hidden />}
      <aside className={cn("fixed inset-y-0 left-0 z-40 flex w-60 flex-col bg-secondary text-zinc-300 transition-transform md:w-16 md:translate-x-0 xl:w-60", open ? "translate-x-0 !w-60" : "-translate-x-full")} aria-label="Sidebar">
        <div className="flex h-16 shrink-0 items-center justify-between px-5 md:px-3 xl:px-5">
          <Link href="/dashboard" className="flex items-baseline gap-2 font-display text-lg font-extrabold text-white"><span>N<span className="text-primary md:hidden xl:inline">utroPact</span></span><span className="rounded bg-primary/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-primary md:hidden xl:inline">Admin</span></Link>
          <button type="button" aria-label="Close menu" className="md:hidden" onClick={onClose}><X className="h-5 w-5" /></button>
        </div>
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2" aria-label="Main">
          {NAV.map((g) => {
            const items = g.items.map((i) => (
              <RequireRole key={i.href} role={i.roles ?? ["VIEWER", "MANAGER", "ADMIN", "SUPER_ADMIN"]}>
                <Link href={i.href} title={i.label} aria-current={active(i.href) ? "page" : undefined} className={cn("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium hover:bg-white/10 hover:text-white md:justify-center xl:justify-start", open && "!justify-start", active(i.href) && "bg-primary text-white hover:bg-primary")}>
                  <i.icon className="h-5 w-5 shrink-0" aria-hidden /><span className={cn("md:hidden xl:inline", open && "!inline")}>{i.label}</span>
                  {i.href === "/security" && (critical.data ?? 0) > 0 && <span aria-label={`${critical.data} critical events in the last 24 hours`} className="ml-auto rounded-full bg-error px-1.5 text-[11px] font-bold text-white md:hidden xl:inline">{critical.data}</span>}
                  {i.href === "/reviews" && (pending.data ?? 0) > 0 && <span aria-label={`${pending.data} pending`} className="ml-auto rounded-full bg-warning px-1.5 text-[11px] font-bold text-white md:hidden xl:inline">{pending.data}</span>}
                  {i.href === "/testimonials" && (pendingTestimonials.data ?? 0) > 0 && <span aria-label={`${pendingTestimonials.data} pending`} className="ml-auto rounded-full bg-warning px-1.5 text-[11px] font-bold text-white md:hidden xl:inline">{pendingTestimonials.data}</span>}
                </Link>
              </RequireRole>
            ));
            return (
              <div key={g.group}>
                <p className={cn("mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 md:hidden xl:block", open && "!block")}>{g.group}</p>
                <div className="space-y-0.5">{items}</div>
              </div>
            );
          })}
        </nav>
        <div className="border-t border-white/10 p-3">
          <div className="mb-2 flex items-center gap-3 px-1 md:justify-center xl:justify-start">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">{initials}</span>
            <div className={cn("min-w-0 md:hidden xl:block", open && "!block")}>
              <p className="truncate text-sm font-semibold text-white">{admin?.firstName} {admin?.lastName}</p>
              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide">{admin?.role?.replace("_", " ")}</span>
            </div>
          </div>
          <button type="button" onClick={() => logout()} title="Log out" className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium hover:bg-white/10 hover:text-white md:justify-center xl:justify-start"><LogOut className="h-5 w-5" aria-hidden /><span className={cn("md:hidden xl:inline", open && "!inline")}>Log out</span></button>
        </div>
      </aside>
    </>
  );
}

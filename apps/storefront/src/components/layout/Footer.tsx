import Link from "next/link";
import { cfg, navItems, safeHref } from "@/lib/nav";
import type { PublicSettings } from "@/lib/api/public-settings";
import { SITE_NAME } from "@/lib/site";
import type { Category, NavMenu } from "@/types/api";
import { NavLink } from "./NavLink";

const LEGAL = [
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms & Conditions" },
  { href: "/refund-policy", label: "Refund Policy" },
  { href: "/shipping-policy", label: "Shipping Policy" },
];
const SOCIALS: Record<string, { label: string; icon: string }> = {
  instagram: { label: "Instagram", icon: "📸" }, facebook: { label: "Facebook", icon: "📘" }, twitter: { label: "Twitter / X", icon: "𝕏" }, youtube: { label: "YouTube", icon: "▶️" }, whatsapp: { label: "WhatsApp", icon: "💬" },
  linkedin: { label: "LinkedIn", icon: "💼" }, pinterest: { label: "Pinterest", icon: "📌" }, snapchat: { label: "Snapchat", icon: "👻" }, tiktok: { label: "TikTok", icon: "🎵" },
};
const PAYMENTS: Record<string, string> = { visa: "Visa", mastercard: "Mastercard", rupay: "RuPay", upi: "UPI", netbanking: "Net Banking", cod: "COD" };

export function Footer({ settings, categories, menu }: { settings: PublicSettings; categories: Category[]; menu?: NavMenu | null }) {
  const col = "text-sm text-zinc-400 hover:text-white";
  const c = cfg(menu);
  // CMS columns: top-level items are columns, their children the links. Falls back to the built-in columns when none are configured.
  const columns = navItems(menu).filter((x) => x.children.length > 0).slice(0, 4);
  // Social links: the admin Settings (Social Media tab) are the source of truth. The CMS footer-menu socials are kept as a fallback
  // for stores that configured them there before the Settings tab existed.
  const SOCIAL_KEYS = [
    { key: "social.instagram_url" as const, label: "Instagram", icon: "📸" },
    { key: "social.facebook_url" as const, label: "Facebook", icon: "📘" },
    { key: "social.twitter_url" as const, label: "Twitter / X", icon: "𝕏" },
    { key: "social.youtube_url" as const, label: "YouTube", icon: "▶️" },
    { key: "social.linkedin_url" as const, label: "LinkedIn", icon: "💼" },
    { key: "social.pinterest_url" as const, label: "Pinterest", icon: "📌" },
  ];
  const waNum = settings["social.whatsapp_number"] || settings["store.whatsapp_number"];
  const fromSettings = [
    ...SOCIAL_KEYS.filter(({ key }) => /^https?:\/\//i.test(settings[key] || "")).map(({ key, label, icon }) => ({ key, label, icon, url: settings[key] })),
    ...(waNum && /^\+?\d[\d\s\-()]{7,}$/.test(waNum.trim()) ? [{ key: "wa", label: "WhatsApp", icon: "💬", url: `https://wa.me/${waNum.replace(/[^+\d]/g, "").replace(/^\+/, "")}` }] : []),
  ];
  const fromCms = Object.entries(SOCIALS).filter(([k]) => c.social?.[k]?.enabled && /^https?:\/\//i.test(safeHref(c.social?.[k]?.url) ?? "")).map(([k, v]) => ({ ...v, key: k, url: safeHref(c.social[k].url)! }));
  const socials = fromSettings.length ? fromSettings : fromCms;
  const ct = c.contact ?? {};
  const contact = [
    ct.showAddress !== false && typeof ct.address === "string" && ct.address.trim() ? { k: "a", node: <span className="whitespace-pre-line">{ct.address}</span> } : null,
    ct.showPhone !== false && typeof ct.phone === "string" && ct.phone.trim() ? { k: "p", node: <a href={`tel:${ct.phone.replace(/[^+\d]/g, "")}`} className={col}>{ct.phone}</a> } : null,
    ct.showEmail !== false && typeof ct.email === "string" && ct.email.trim() ? { k: "e", node: <a href={`mailto:${ct.email.trim()}`} className={col}>{ct.email}</a> } : null,
  ].filter((x): x is { k: string; node: JSX.Element } => !!x);
  const copyright = (typeof c.bottom?.copyright === "string" && c.bottom.copyright.trim() ? c.bottom.copyright : `© {year} ${SITE_NAME}. All rights reserved.`).replaceAll("{year}", String(new Date().getFullYear()));
  const payments: string[] = c.bottom?.showPayments && Array.isArray(c.bottom.payments) ? c.bottom.payments.filter((p: unknown): p is string => typeof p === "string" && p in PAYMENTS) : [];

  return (
    <footer className="mt-20 bg-secondary text-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        <div>
          <p className="font-display text-2xl font-extrabold">{(settings["store.name"] || SITE_NAME).slice(0, 5)}<span className="text-primary">{(settings["store.name"] || SITE_NAME).slice(5)}</span></p>
          <p className="mt-3 max-w-xs text-sm text-zinc-400">Premium, lab-tested sports nutrition for every Indian athlete.</p>
          {contact.length > 0 && <ul className="mt-4 space-y-1.5 text-sm text-zinc-400">{contact.map((x) => <li key={x.k}>{x.node}</li>)}</ul>}
          {socials.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="Social media">
              {socials.map((s) => <li key={s.key}><a href={s.url} target="_blank" rel="noopener noreferrer" aria-label={s.label} title={s.label} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-base hover:bg-white/20">{s.icon}</a></li>)}
            </ul>
          )}
        </div>
        {columns.length > 0 ? columns.map((cl) => (
          <div key={cl.label}>
            <h2 className="font-display font-bold">{cl.label}</h2>
            <ul className="mt-3 space-y-2">{cl.children.map((l) => <li key={l.label + l.href}><NavLink item={l} className={col}>{l.label}</NavLink></li>)}</ul>
          </div>
        )) : (<>
          <div>
            <h2 className="font-display font-bold">Shop</h2>
            <ul className="mt-3 space-y-2">
              <li><Link href="/products" className={col}>All products</Link></li>
              {categories.filter((x) => !x.parentId).slice(0, 6).map((x) => <li key={x.id}><Link href={`/category/${x.slug}`} className={col}>{x.name}</Link></li>)}
            </ul>
          </div>
          <div>
            <h2 className="font-display font-bold">Help</h2>
            <ul className="mt-3 space-y-2">
              <li><Link href="/blog" className={col}>Blog</Link></li>
              <li><Link href="/about" className={col}>About us</Link></li>
              <li><Link href="/contact" className={col}>Contact us</Link></li>
              <li><Link href="/track-order" className={col}>Track your order</Link></li>
              <li><Link href="/account/dashboard" className={col}>My account</Link></li>
              {LEGAL.slice(2).map((l) => <li key={l.href}><Link href={l.href} className={col}>{l.label}</Link></li>)}
            </ul>
          </div>
          <div>
            <h2 className="font-display font-bold">Legal</h2>
            <ul className="mt-3 space-y-2">{LEGAL.slice(0, 2).map((l) => <li key={l.href}><Link href={l.href} className={col}>{l.label}</Link></li>)}</ul>
          </div>
        </>)}
      </div>
      <div className="flex flex-col items-center justify-center gap-3 border-t border-white/10 px-4 py-5 text-xs text-zinc-500 sm:flex-row sm:justify-between sm:px-6">
        <span>{copyright}</span>
        {payments.length > 0 && <ul className="flex flex-wrap gap-1.5" aria-label="Accepted payments">{payments.map((p) => <li key={p} className="rounded border border-white/20 px-2 py-0.5 text-[11px] font-semibold text-zinc-300">{PAYMENTS[p]}</li>)}</ul>}
      </div>
    </footer>
  );
}

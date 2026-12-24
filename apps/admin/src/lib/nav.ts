/**
 * Navigation builder data model. The API stores two JSON values per menu (header | footer | mobile):
 *   • `items`  — the original array format `[{ label, href, children?: [...] }]`, now optionally enriched with
 *                `target`, `enabled`, `badge`, `badgeColor`, `icon`, `sortOrder`. Old rows (no new fields) still load and render.
 *                Footer: each top-level item is a COLUMN (label = heading, children = links).
 *   • `config` — everything that is not a list: header announcement bar + CTA, footer social/contact/bottom bar, mobile banner + quick links.
 * Unknown properties on stored items are preserved when the menu is saved.
 */
export type NavLocation = "header" | "footer" | "mobile";
export const BADGE_COLORS = ["red", "green", "blue", "amber", "purple"] as const;
export type BadgeColor = (typeof BADGE_COLORS)[number];
export const BADGE_CLASS: Record<BadgeColor, string> = { red: "bg-red-100 text-red-700", green: "bg-green-100 text-green-700", blue: "bg-blue-100 text-blue-700", amber: "bg-amber-100 text-amber-800", purple: "bg-purple-100 text-purple-700" };

export const ICONS: { emoji: string; label: string }[] = [
  { emoji: "🏠", label: "Home" }, { emoji: "🛍️", label: "Shop" }, { emoji: "📦", label: "Products" }, { emoji: "💊", label: "Supplements" }, { emoji: "🌿", label: "Wellness" },
  { emoji: "⭐", label: "Bestsellers" }, { emoji: "📰", label: "Blog" }, { emoji: "📞", label: "Contact" }, { emoji: "ℹ️", label: "About" }, { emoji: "🎁", label: "Offers" },
  { emoji: "🔥", label: "New Arrivals" }, { emoji: "❤️", label: "Wishlist" }, { emoji: "👤", label: "Account" }, { emoji: "🛒", label: "Cart" }, { emoji: "🔍", label: "Search" },
];

export const COLOR_SWATCHES = ["#FF6B00", "#1A1A2E", "#DC2626", "#16A34A", "#2563EB", "#D97706", "#7C3AED", "#FFFFFF", "#000000"];
export const isHex = (v: string) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim());

export const SOCIALS = [
  { key: "instagram", label: "Instagram" }, { key: "facebook", label: "Facebook" }, { key: "twitter", label: "Twitter / X" }, { key: "youtube", label: "YouTube" }, { key: "whatsapp", label: "WhatsApp" },
  { key: "linkedin", label: "LinkedIn" }, { key: "pinterest", label: "Pinterest" }, { key: "snapchat", label: "Snapchat" }, { key: "tiktok", label: "TikTok" },
] as const;
export type SocialKey = (typeof SOCIALS)[number]["key"];
export const PAYMENT_BADGES = [{ key: "visa", label: "Visa" }, { key: "mastercard", label: "Mastercard" }, { key: "rupay", label: "RuPay" }, { key: "upi", label: "UPI" }, { key: "netbanking", label: "Net Banking" }, { key: "cod", label: "COD" }] as const;
export const CTA_STYLES = [{ value: "primary", label: "Primary (filled)" }, { value: "outline", label: "Outline" }, { value: "ghost", label: "Ghost" }] as const;
export const MAX_FOOTER_COLUMNS = 4;
export const MAX_QUICK_LINKS = 5;

// ── items ────────────────────────────────────────────────────────────────

/** Editable form of a menu item. `key` is UI-only (stable React key); `extra` carries unknown stored properties through a save. */
export interface Item { key: string; label: string; href: string; newTab: boolean; enabled: boolean; badge: string; badgeColor: BadgeColor; icon: string; children: Item[]; extra: Record<string, unknown> }
let seq = 0;
export const uid = () => `n${Date.now().toString(36)}${(seq++).toString(36)}`;
export const blankItem = (): Item => ({ key: uid(), label: "", href: "", newTab: false, enabled: true, badge: "", badgeColor: "red", icon: "", children: [], extra: {} });

const KNOWN = new Set(["label", "href", "url", "target", "enabled", "badge", "badgeColor", "icon", "sortOrder", "children"]);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Reads ANY stored shape (old `{label, href|url, children}` or the enriched one) — missing fields get defaults. */
export function readItems(raw: unknown, depth = 0): Item[] {
  if (!Array.isArray(raw)) return [];
  const list = raw.map((r, i) => ({ r: rec(r), i })).sort((a, b) => (Number(a.r.sortOrder ?? a.i) - Number(b.r.sortOrder ?? b.i)) || a.i - b.i);
  return list.map(({ r }) => ({
    key: uid(), label: str(r.label), href: str(r.href) || str(r.url), newTab: r.target === "_blank", enabled: r.enabled !== false, badge: str(r.badge),
    badgeColor: (BADGE_COLORS as readonly string[]).includes(str(r.badgeColor)) ? (r.badgeColor as BadgeColor) : "red", icon: str(r.icon),
    children: depth < 2 ? readItems(r.children, depth + 1) : [], extra: Object.fromEntries(Object.entries(r).filter(([k]) => !KNOWN.has(k))),
  }));
}

/** Writes the enriched format (sortOrder = position). Empty optional fields are omitted so old consumers see the same shape as before. */
export function writeItems(items: Item[]): Record<string, unknown>[] {
  return items.map((it, i) => ({
    ...it.extra, label: it.label.trim(), ...(it.href.trim() ? { href: it.href.trim() } : {}), ...(it.newTab ? { target: "_blank" } : {}), enabled: it.enabled,
    ...(it.badge.trim() ? { badge: it.badge.trim(), badgeColor: it.badgeColor } : {}), ...(it.icon ? { icon: it.icon } : {}), sortOrder: i,
    ...(it.children.length ? { children: writeItems(it.children) } : {}),
  }));
}

export const isValidUrl = (v: string) => /^(\/(?!\/)|https?:\/\/|mailto:|tel:|#)/i.test(v.trim());
/** Collects problems (and the offending item keys) so the UI can block saving and highlight rows. */
export function validateItems(items: Item[], where: string, bad: Set<string>, out: string[], opts: { href: boolean } = { href: true }) {
  items.forEach((it, i) => {
    const at = `${where} ${i + 1}${it.label.trim() ? ` (“${it.label.trim()}”)` : ""}`;
    if (!it.label.trim()) { out.push(`${at}: label is required`); bad.add(it.key); }
    if (opts.href && it.children.length === 0 && !it.href.trim()) { out.push(`${at}: URL is required`); bad.add(it.key); }
    else if (it.href.trim() && !isValidUrl(it.href)) { out.push(`${at}: URL must start with “/” or “https://”`); bad.add(it.key); }
    validateItems(it.children, `${at} › sub-item`, bad, out, opts);
  });
}

// ── config ───────────────────────────────────────────────────────────────

export interface HeaderConfig { announcement: { enabled: boolean; text: string; href: string; bgColor: string; textColor: string }; cta: { enabled: boolean; label: string; href: string; style: "primary" | "outline" | "ghost" }; megaMenu: { enabled: boolean; columns: number; items: { heading: string; links: { label: string; href: string }[] }[] } }
export interface FooterConfig {
  social: Record<SocialKey, { enabled: boolean; url: string }>;
  contact: { address: string; phone: string; email: string; showAddress: boolean; showPhone: boolean; showEmail: boolean };
  bottom: { copyright: string; showPayments: boolean; payments: string[] };
}
export interface MobileConfig { banner: { enabled: boolean; imageUrl: string; href: string; alt: string }; quickLinks: { key: string; icon: string; label: string; href: string }[]; bottomBar: { enabled: boolean; items: { label: string; href: string; icon: string }[] } }
export type NavConfig = HeaderConfig | FooterConfig | MobileConfig;

const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
export function readHeaderConfig(raw: unknown): HeaderConfig {
  const c = rec(raw), a = rec(c.announcement), b = rec(c.cta), mm = rec(c.megaMenu);
  return {
    announcement: { enabled: bool(a.enabled, false), text: str(a.text), href: str(a.href), bgColor: str(a.bgColor) || "#FF6B00", textColor: str(a.textColor) || "#FFFFFF" },
    cta: { enabled: bool(b.enabled, false), label: str(b.label), href: str(b.href), style: (["primary", "outline", "ghost"] as const).find((s) => s === b.style) ?? "primary" },
    megaMenu: {
      enabled: bool(mm.enabled, false),
      columns: Math.min(Math.max(Number(mm.columns) || 3, 1), 4),
      items: Array.isArray(mm.items) ? mm.items.map((it: any) => ({
        heading: str(it.heading),
        links: Array.isArray(it.links) ? it.links.map((lk: any) => ({ label: str(lk.label), href: str(lk.href) })).filter((lk: any) => lk.label.trim()) : []
      })).filter((it: any) => it.heading.trim()) : [],
    },
  };
}
export function readFooterConfig(raw: unknown): FooterConfig {
  const c = rec(raw), s = rec(c.social), ct = rec(c.contact), bt = rec(c.bottom);
  return {
    social: Object.fromEntries(SOCIALS.map(({ key }) => [key, { enabled: bool(rec(s[key]).enabled, false), url: str(rec(s[key]).url) }])) as FooterConfig["social"],
    contact: { address: str(ct.address), phone: str(ct.phone), email: str(ct.email), showAddress: bool(ct.showAddress, true), showPhone: bool(ct.showPhone, true), showEmail: bool(ct.showEmail, true) },
    bottom: { copyright: str(bt.copyright) || "© {year} NutroPact. All rights reserved.", showPayments: bool(bt.showPayments, false), payments: Array.isArray(bt.payments) ? bt.payments.filter((p): p is string => typeof p === "string") : [] },
  };
}
export function readMobileConfig(raw: unknown): MobileConfig {
  const c = rec(raw), b = rec(c.banner);
  return {
    banner: { enabled: bool(b.enabled, false), imageUrl: str(b.imageUrl), href: str(b.href), alt: str(b.alt) },
    quickLinks: (Array.isArray(c.quickLinks) ? c.quickLinks : []).slice(0, MAX_QUICK_LINKS).map((q) => ({ key: uid(), icon: str(rec(q).icon), label: str(rec(q).label), href: str(rec(q).href) })),
    bottomBar: {
      enabled: bool(rec(c.bottomBar).enabled, false),
      items: Array.isArray((rec(c.bottomBar) as any).items) ? (rec(c.bottomBar) as any).items.map((it: any) => ({ label: str(it.label), href: str(it.href), icon: str(it.icon) })) : [],
    },
  };
}
export const readConfig = (loc: NavLocation, raw: unknown): NavConfig => (loc === "header" ? readHeaderConfig(raw) : loc === "footer" ? readFooterConfig(raw) : readMobileConfig(raw));

export function writeConfig(loc: NavLocation, cfg: NavConfig): Record<string, unknown> {
  if (loc === "mobile") { const m = cfg as MobileConfig; return { banner: m.banner, quickLinks: m.quickLinks.slice(0, MAX_QUICK_LINKS).map(({ icon, label, href }) => ({ icon, label: label.trim(), href: href.trim() })) }; }
  return { ...cfg };
}

export interface Draft { items: Item[]; config: NavConfig }
export const readDraft = (loc: NavLocation, menu?: { items?: unknown; config?: unknown }): Draft => ({ items: readItems(menu?.items), config: readConfig(loc, menu?.config) });
export const writeDraft = (loc: NavLocation, d: Draft) => ({ items: writeItems(d.items), config: writeConfig(loc, d.config) });
/** Stable string used to decide whether a tab has unsaved changes. */
export const snapshot = (loc: NavLocation, d: Draft) => JSON.stringify(writeDraft(loc, d));

export function validateDraft(loc: NavLocation, d: Draft): { errors: string[]; bad: Set<string> } {
  const errors: string[] = [], bad = new Set<string>();
  validateItems(d.items, loc === "footer" ? "Column" : "Item", bad, errors, { href: loc !== "footer" });
  if (loc === "footer" && d.items.length > MAX_FOOTER_COLUMNS) errors.push(`At most ${MAX_FOOTER_COLUMNS} footer columns`);
  if (loc === "header") {
    const c = d.config as HeaderConfig;
    if (c.announcement.enabled && !c.announcement.text.trim()) errors.push("Announcement bar: text is required when enabled");
    if (c.announcement.href.trim() && !isValidUrl(c.announcement.href)) errors.push("Announcement bar: link must start with “/” or “https://”");
    if (!isHex(c.announcement.bgColor) || !isHex(c.announcement.textColor)) errors.push("Announcement bar: colours must be hex values like #FF6B00");
    if (c.cta.enabled && (!c.cta.label.trim() || !isValidUrl(c.cta.href))) errors.push("Header button: label and a valid URL are required when enabled");
    if (c.megaMenu.enabled) {
      if (c.megaMenu.items.length === 0) errors.push("Mega menu: add at least one column");
      c.megaMenu.items.forEach((it, i) => {
        if (!it.heading.trim()) errors.push(`Mega menu column ${i + 1}: heading is required`);
        it.links.forEach((lk, j) => {
          if (!lk.label.trim()) errors.push(`Mega menu column ${i + 1} link ${j + 1}: label is required`);
          if (lk.href.trim() && !isValidUrl(lk.href)) errors.push(`Mega menu column ${i + 1} link ${j + 1}: URL must start with “/” or “https://”`);
        });
      });
    }
  } else if (loc === "footer") {
    const c = d.config as FooterConfig;
    for (const s of SOCIALS) { const v = c.social[s.key]; if (v.enabled && !/^https?:\/\//i.test(v.url.trim())) errors.push(`${s.label}: enter a full https:// URL`); }
    if (c.contact.email.trim() && !/^\S+@\S+\.\S+$/.test(c.contact.email.trim())) errors.push("Contact email is not valid");
  } else {
    const c = d.config as MobileConfig;
    if (c.banner.enabled && (!c.banner.imageUrl.trim() || !/^(https?:\/\/|\/)/i.test(c.banner.imageUrl.trim()))) errors.push("Featured banner: a valid image URL is required when enabled");
    if (c.banner.href.trim() && !isValidUrl(c.banner.href)) errors.push("Featured banner: link must start with “/” or “https://”");
    c.quickLinks.forEach((q, i) => { if (!q.label.trim() || !isValidUrl(q.href)) { errors.push(`Quick link ${i + 1}: label and a valid URL are required`); bad.add(q.key); } });
    if (c.bottomBar.enabled) {
      c.bottomBar.items.forEach((it, i) => {
        if (!it.label.trim()) errors.push(`Bottom bar item ${i + 1}: label is required`);
        if (it.href.trim() && !isValidUrl(it.href)) errors.push(`Bottom bar item ${i + 1}: URL must start with “/” or “https://”`);
      });
    }
  }
  return { errors, bad };
}

export function summarize(loc: NavLocation, d: Draft): string {
  const n = d.items.length, kids = d.items.filter((i) => i.children.length > 0).length, off = d.items.filter((i) => !i.enabled).length;
  if (loc === "footer") return `${n} column${n === 1 ? "" : "s"} | ${d.items.reduce((a, c) => a + c.children.length, 0)} links`;
  if (loc === "mobile") return `${n} mobile item${n === 1 ? "" : "s"} | ${(d.config as MobileConfig).quickLinks.length} quick links`;
  return `${n} header item${n === 1 ? "" : "s"} | ${kids} ${kids === 1 ? "has" : "have"} children${off ? ` | ${off} disabled` : ""}`;
}

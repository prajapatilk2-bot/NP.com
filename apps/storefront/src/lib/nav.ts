import type { MenuItem, NavMenu } from "@/types/api";
import type { LinkTarget } from "@nutropact/blocks";

/** Everything here tolerates old/partial CMS data: missing fields fall back to defaults, unsafe URLs are dropped. */
export const BADGE_CLASS: Record<string, string> = { red: "bg-red-100 text-red-700", green: "bg-green-100 text-green-700", blue: "bg-blue-100 text-blue-700", amber: "bg-amber-100 text-amber-800", purple: "bg-purple-100 text-purple-700" };
export const isHex = (v?: string) => !!v && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim());

/** Resolve a LinkTarget to a URL string. If the input is already a string, return it as-is.
 * If it's a LinkTarget object, resolve internal references (page, product, category,
 * collection) to their public URLs. For external URLs, return as-is. */
export function resolveLink(link: string | LinkTarget | null | undefined): string | undefined {
  if (!link) return undefined;
  if (typeof link === "string") return link;
  switch (link.type) {
    case "page":
      return `/p/${link.pageId}`;
    case "product":
      return `/products/${link.productId}`;
    case "category":
      return `/shop/${link.categoryId}`;
    case "collection":
      return `/collections/${link.collectionId}`;
    case "faq":
      return `#faq-${link.faqId}`;
    case "url":
      return link.url;
    case "phone":
      return `tel:${link.value}`;
    case "email":
      return `mailto:${link.value}`;
    case "whatsapp":
      return `https://wa.me/${link.value}`;
    case "anchor":
      return `#${link.anchor}`;
    default:
      return undefined;
  }
}

/** Allows internal paths, http(s), mailto, tel, hash. Anything else (javascript:, data:…) is rejected. */
export const safeHref = (v?: string): string | undefined => { const h = v?.trim(); return h && /^(\/(?!\/)|https?:\/\/|mailto:|tel:|#)/i.test(h) ? h : undefined; };

export interface NavItem { label: string; href: string; external: boolean; badge?: string; badgeColor: string; icon?: string; children: NavItem[] }
/** Enabled, labelled, sorted items; children kept only when they have a safe href. */
export function navItems(menu?: NavMenu | null, depth = 0): NavItem[] {
  return itemsOf(menu?.items, depth);
}
function itemsOf(raw: MenuItem[] | undefined, depth: number): NavItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((r, i) => ({ r, i })).filter(({ r }) => r && typeof r === "object" && r.enabled !== false && typeof r.label === "string" && r.label.trim())
    .sort((a, b) => (Number(a.r.sortOrder ?? a.i) - Number(b.r.sortOrder ?? b.i)) || a.i - b.i)
    .map(({ r }) => {
      const href = resolveLink(r.href as any) ?? "";
      return {
        label: r.label.trim(),
        href,
        // newTab is set by LinkTarget.url items; target="_blank" is the legacy fallback
        external: (r as any).newTab === true || r.target === "_blank",
        badge: r.badge?.trim() || undefined,
        badgeColor: r.badgeColor ?? "red",
        icon: r.icon || undefined,
        children: depth < 2 ? itemsOf(r.children, depth + 1) : [],
      };
    })
    .filter((it) => it.href || it.children.length > 0);
}

export const cfg = (menu?: NavMenu | null): Record<string, any> => (menu?.config && typeof menu.config === "object" ? (menu.config as Record<string, any>) : {});

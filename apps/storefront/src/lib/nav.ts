import type { MenuItem, NavMenu } from "@/types/api";

/** Everything here tolerates old/partial CMS data: missing fields fall back to defaults, unsafe URLs are dropped. */
export const BADGE_CLASS: Record<string, string> = { red: "bg-red-100 text-red-700", green: "bg-green-100 text-green-700", blue: "bg-blue-100 text-blue-700", amber: "bg-amber-100 text-amber-800", purple: "bg-purple-100 text-purple-700" };
export const isHex = (v?: string) => !!v && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim());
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
      const href = safeHref(r.href ?? r.url) ?? "";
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

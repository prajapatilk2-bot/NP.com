import Link from "next/link";
import type { ReactNode } from "react";
import { BADGE_CLASS, type NavItem } from "@/lib/nav";

export function Badge({ item }: { item: Pick<NavItem, "badge" | "badgeColor"> }) {
  if (!item.badge) return null;
  return <span className={`ml-1.5 rounded-full px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase leading-none ${BADGE_CLASS[item.badgeColor] ?? BADGE_CLASS.red}`}>{item.badge}</span>;
}

/** Link that opens in a new tab (with rel) when the CMS item asks for it. */
export function NavLink({ item, className, onClick, children }: { item: NavItem; className?: string; onClick?: () => void; children?: ReactNode }) {
  const ext = item.external || /^https?:\/\//i.test(item.href);
  const content = children ?? (<>{item.icon && <span aria-hidden className="mr-1.5">{item.icon}</span>}{item.label}<Badge item={item} /></>);
  if (!item.href) return <span className={className}>{content}</span>;
  if (ext || /^(mailto:|tel:)/i.test(item.href)) return <a href={item.href} className={className} onClick={onClick} {...(item.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{content}</a>;
  return <Link href={item.href} className={className} onClick={onClick}>{content}</Link>;
}

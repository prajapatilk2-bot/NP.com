import Link from "next/link";
import { cfg, isHex, safeHref } from "@/lib/nav";
import type { NavMenu } from "@/types/api";

export function AnnouncementBar({ menu }: { menu?: NavMenu | null }) {
  const a = cfg(menu)?.announcement;
  const text = typeof a?.text === "string" ? a.text.trim() : "";
  if (!a?.enabled || !text) return null;
  const style = { background: isHex(a.bgColor) ? a.bgColor : "#FF6B00", color: isHex(a.textColor) ? a.textColor : "#FFFFFF" };
  const href = safeHref(a.href);
  const cls = "block px-4 py-2 text-center text-xs font-medium sm:text-sm";
  return href ? (/^https?:/i.test(href) ? <a href={href} style={style} className={cls}>{text}</a> : <Link href={href} style={style} className={cls}>{text}</Link>) : <div style={style} className={cls}>{text}</div>;
}

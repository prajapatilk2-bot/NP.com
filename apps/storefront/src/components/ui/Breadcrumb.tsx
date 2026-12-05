import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { breadcrumbSchema } from "@/lib/structured-data";
import { SITE_URL } from "@/lib/site";

export interface Crumb { label: string; href?: string }

/** Visible breadcrumb + schema.org BreadcrumbList JSON-LD. The last crumb is the current page (no link). */
export function Breadcrumb({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-sm">
      <ol className="flex flex-wrap items-center gap-1 text-zinc-500">
        {items.map((c, i) => (
          <li key={`${c.label}-${i}`} className="flex items-center gap-1">
            {c.href && i < items.length - 1 ? <Link href={c.href} className="hover:text-primary">{c.label}</Link> : <span aria-current={i === items.length - 1 ? "page" : undefined} className="font-medium text-secondary">{c.label}</span>}
            {i < items.length - 1 && <ChevronRight className="h-3.5 w-3.5" aria-hidden />}
          </li>
        ))}
      </ol>
      {breadcrumbSchema(items.map((c) => ({ name: c.label, ...(c.href ? { url: `${SITE_URL}${c.href}` } : {}) })))}
    </nav>
  );
}

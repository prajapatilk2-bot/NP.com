import Link from "next/link";
import { SITE_NAME } from "@/lib/site";
import type { Category } from "@/types/api";

// TODO: footer legal/support links are static; wire to the CMS "footer" menu (getMenu("footer")) when content exists.
const LEGAL = [
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms & Conditions" },
  { href: "/refund-policy", label: "Refund Policy" },
  { href: "/shipping-policy", label: "Shipping Policy" },
];

export function Footer({ categories }: { categories: Category[] }) {
  const col = "text-sm text-zinc-400 hover:text-white";
  return (
    <footer className="mt-20 bg-secondary text-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        <div>
          <p className="font-display text-2xl font-extrabold">{SITE_NAME.slice(0, 5)}<span className="text-primary">{SITE_NAME.slice(5)}</span></p>
          <p className="mt-3 max-w-xs text-sm text-zinc-400">Premium, lab-tested sports nutrition for every Indian athlete.</p>
        </div>
        <div>
          <h2 className="font-display font-bold">Shop</h2>
          <ul className="mt-3 space-y-2">
            <li><Link href="/products" className={col}>All products</Link></li>
            {categories.filter((c) => !c.parentId).slice(0, 6).map((c) => <li key={c.id}><Link href={`/category/${c.slug}`} className={col}>{c.name}</Link></li>)}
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
      </div>
      <div className="border-t border-white/10 py-5 text-center text-xs text-zinc-500">© {new Date().getFullYear()} {SITE_NAME}. All rights reserved.</div>
    </footer>
  );
}

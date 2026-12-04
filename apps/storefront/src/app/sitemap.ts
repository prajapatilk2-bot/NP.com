import type { MetadataRoute } from "next";
import { getCategories } from "@/lib/api/categories";
import { getProducts } from "@/lib/api/products";
import { SITE_URL } from "@/lib/site";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = ["", "/products", "/track-order", "/privacy", "/terms", "/refund-policy", "/shipping-policy"].map((p) => ({ url: `${SITE_URL}${p}` }));
  const flat = (cs: { slug: string; children?: unknown[] }[]): string[] => cs.flatMap((c) => [c.slug, ...flat((c.children ?? []) as { slug: string }[])]);
  const cats = await getCategories();
  for (const s of flat(cats.data ?? [])) entries.push({ url: `${SITE_URL}/category/${s}` });
  // Paginate through the catalogue (API caps limit at 100). Failures just shorten the sitemap.
  for (let page = 1; page <= 50; page++) {
    const r = await getProducts({ page, limit: 100 });
    if (!r.data) break;
    for (const p of r.data.data) entries.push({ url: `${SITE_URL}/products/${p.slug}` });
    if (page >= r.data.totalPages) break;
  }
  return entries;
}

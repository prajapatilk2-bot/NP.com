import type { MetadataRoute } from "next";
import { getSitemapData } from "@/lib/api/seo";
import { SITE_URL } from "@/lib/site";

export const revalidate = 3600;

const STATIC_PRIORITY: Record<string, number> = { "/": 1.0, "/products": 0.9 };

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // If the API is down the sitemap still lists the core static pages rather than failing.
  const { data } = await getSitemapData();
  const pages = [...(data?.staticPages ?? ["/", "/products"]), "/blog"];
  return [
    ...pages.map((p) => ({ url: `${SITE_URL}${p === "/" ? "" : p}`, changeFrequency: "daily" as const, priority: STATIC_PRIORITY[p] ?? 0.5 })),
    ...(data?.categories ?? []).map((c) => ({ url: `${SITE_URL}/category/${c.slug}`, lastModified: new Date(c.updatedAt), changeFrequency: "weekly" as const, priority: 0.8 })),
    ...(data?.blog ?? []).map((b) => ({ url: `${SITE_URL}/blog/${b.slug}`, lastModified: new Date(b.updatedAt), changeFrequency: "weekly" as const, priority: 0.6 })),
    ...(data?.products ?? []).map((p) => ({ url: `${SITE_URL}/products/${p.slug}`, lastModified: new Date(p.updatedAt), changeFrequency: "daily" as const, priority: 0.7 })),
  ];
}

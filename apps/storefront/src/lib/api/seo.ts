import { apiFetch } from "./client";

export interface SeoSettings {
  "seo.site_name": string; "seo.site_tagline": string; "seo.default_meta_description": string; "seo.og_default_image": string;
  "seo.twitter_handle": string; "seo.google_verification": string; "seo.bing_verification": string;
  "general.storefront_url": string; "general.company_name": string; "general.company_email": string; "general.company_phone": string; "general.company_address": string;
}
export interface SitemapData {
  products: { slug: string; updatedAt: string; priority: number }[];
  categories: { slug: string; updatedAt: string }[];
  blog?: { slug: string; updatedAt: string }[];
  pages?: { slug: string; updatedAt: string }[];
  staticPages: string[];
}

export const DEFAULT_SEO: SeoSettings = {
  "seo.site_name": "NutroPact", "seo.site_tagline": "Premium Sports Nutrition",
  "seo.default_meta_description": "Shop premium sports nutrition supplements at NutroPact. Protein powders, pre-workouts, vitamins and more.",
  "seo.og_default_image": "", "seo.twitter_handle": "", "seo.google_verification": "", "seo.bing_verification": "",
  "general.storefront_url": (process.env.NEXT_PUBLIC_STOREFRONT_URL || "https://www.nutropact.com").replace(/\/$/, ""),
  "general.company_name": "NutroPact", "general.company_email": "hello@nutropact.com", "general.company_phone": "", "general.company_address": "",
};

/** Never throws: if the API is unreachable the documented defaults are used so pages still render. */
export async function getSeoSettings(): Promise<SeoSettings> {
  const { data } = await apiFetch<Partial<SeoSettings>>("/seo/settings", { revalidate: 300 });
  const merged = { ...DEFAULT_SEO };
  if (data) for (const k of Object.keys(DEFAULT_SEO) as (keyof SeoSettings)[]) if (typeof data[k] === "string" && (data[k] !== "" || k.startsWith("seo.") )) merged[k] = data[k] as string;
  merged["general.storefront_url"] = (merged["general.storefront_url"] || DEFAULT_SEO["general.storefront_url"]).replace(/\/$/, "");
  return merged;
}

export const getSitemapData = () => apiFetch<SitemapData>("/seo/sitemap-data", { revalidate: 3600 });

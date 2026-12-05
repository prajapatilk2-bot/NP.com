import type { Metadata } from "next";
import { DEFAULT_SEO, type SeoSettings } from "@/lib/api/seo";

export interface SeoProps {
  title: string;
  description?: string;
  image?: string;
  url?: string;
  type?: "website" | "product";
  noIndex?: boolean;
  /** Site-wide settings from getSeoSettings(); defaults are used when omitted. */
  settings?: SeoSettings;
}

const trim = (s: string, n = 160) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);

/** Single source of truth for page metadata (title, OG, Twitter, canonical, robots, verification). */
export function buildMetadata({ title, description, image, url, type = "website", noIndex, settings = DEFAULT_SEO }: SeoProps): Metadata {
  const siteName = settings["seo.site_name"] || "NutroPact";
  const fullTitle = `${title} | ${siteName}`;
  const desc = trim(description || settings["seo.default_meta_description"]);
  const img = image || settings["seo.og_default_image"];
  const images = img ? [img] : undefined;
  const handle = settings["seo.twitter_handle"].replace(/^@/, "");
  const google = settings["seo.google_verification"];
  const bing = settings["seo.bing_verification"];
  return {
    title: { absolute: fullTitle },
    description: desc,
    openGraph: { title: fullTitle, description: desc, images, url, // Next's OpenGraph type has no "product"; it is emitted as og:type via `other` below
      type: "website", siteName },
    twitter: { card: "summary_large_image", title: fullTitle, description: desc, images, ...(handle ? { site: `@${handle}` } : {}) },
    alternates: url ? { canonical: url } : undefined,
    robots: noIndex ? "noindex,nofollow" : "index,follow",
    ...(google || bing ? { verification: { ...(google ? { google } : {}), ...(bing ? { other: { "msvalidate.01": bing } } : {}) } } : {}),
    ...(type === "product" ? { other: { "og:type": "product" } } : {}),
  };
}

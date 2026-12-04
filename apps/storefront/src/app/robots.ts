import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/account/", "/checkout", "/cart", "/api/", "/search"] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}

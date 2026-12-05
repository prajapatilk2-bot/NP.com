import { createElement, type ReactElement } from "react";
import type { SeoSettings } from "@/lib/api/seo";

export interface FaqItem { question: string; answer: string }
type Json = Record<string, unknown>;

/** `<script type="application/ld+json">`; "<" is escaped so content can never close the tag. */
export function jsonLdScript(data: Json, key?: string): ReactElement {
  return createElement("script", { key, type: "application/ld+json", dangerouslySetInnerHTML: { __html: JSON.stringify(data).replace(/</g, "\\u003c") } });
}

const ctx = { "@context": "https://schema.org" };

export const organizationSchema = (s: SeoSettings, sameAs: string[] = []) => jsonLdScript({
  ...ctx, "@type": "Organization", name: s["general.company_name"] || s["seo.site_name"], url: s["general.storefront_url"], logo: `${s["general.storefront_url"]}/logo.png`,
  contactPoint: { "@type": "ContactPoint", contactType: "customer service", email: s["general.company_email"], ...(s["general.company_phone"] ? { telephone: s["general.company_phone"] } : {}) },
  sameAs,
}, "ld-org");

export const websiteSchema = (s: SeoSettings) => jsonLdScript({
  ...ctx, "@type": "WebSite", name: s["seo.site_name"], url: s["general.storefront_url"],
  potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: `${s["general.storefront_url"]}/products?q={search_term_string}` }, "query-input": "required name=search_term_string" },
}, "ld-website");

export interface ProductSchemaInput { name: string; description?: string | null; images: string[]; sku?: string; minPrice: number | null; maxPrice: number | null; offerCount: number; inStock: boolean }
export const productSchema = (p: ProductSchemaInput, url: string) => jsonLdScript({
  ...ctx, "@type": "Product", name: p.name, description: p.description ?? undefined, image: p.images, sku: p.sku, url,
  brand: { "@type": "Brand", name: "NutroPact" },
  offers: {
    "@type": "AggregateOffer", priceCurrency: "INR", lowPrice: p.minPrice ?? undefined, highPrice: p.maxPrice ?? undefined, offerCount: p.offerCount,
    availability: p.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    seller: { "@type": "Organization", name: "NutroPact" },
  },
}, "ld-product");

export const breadcrumbSchema = (items: { name: string; url?: string }[]) => jsonLdScript({
  ...ctx, "@type": "BreadcrumbList",
  itemListElement: items.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, ...(c.url ? { item: c.url } : {}) })),
}, "ld-breadcrumb");

export const faqSchema = (items: FaqItem[]) => jsonLdScript({
  ...ctx, "@type": "FAQPage",
  mainEntity: items.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
}, "ld-faq");

export const itemListSchema = (name: string, items: { url: string }[]) => jsonLdScript({
  ...ctx, "@type": "ItemList", name, numberOfItems: items.length,
  itemListElement: items.slice(0, 10).map((it, i) => ({ "@type": "ListItem", position: i + 1, url: it.url })),
}, "ld-itemlist");

/** Parses the API's untyped JSON column defensively. */
export function parseFaq(v: unknown): FaqItem[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => (x && typeof x === "object" && typeof (x as FaqItem).question === "string" && typeof (x as FaqItem).answer === "string" && (x as FaqItem).question.trim() && (x as FaqItem).answer.trim() ? [{ question: (x as FaqItem).question, answer: (x as FaqItem).answer }] : []));
}

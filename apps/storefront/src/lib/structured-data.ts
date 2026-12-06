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

/** Voice-assistant hint: the elements an assistant should read aloud. */
export const SPEAKABLE = { "@type": "SpeakableSpecification", cssSelector: [".product-title", ".product-description-lead"] };

export interface ProductSchemaInput { name: string; description?: string | null; images: string[]; sku?: string; minPrice: number | null; maxPrice: number | null; offerCount: number; inStock: boolean; rating?: { value: number; count: number } | null }
export const productSchema = (p: ProductSchemaInput, url: string) => jsonLdScript({
  ...ctx, "@type": "Product", name: p.name, description: p.description ?? undefined, image: p.images, sku: p.sku, url,
  brand: { "@type": "Brand", name: "NutroPact" },
  // Live ratings only — omitted entirely until the product has approved reviews.
  ...(p.rating && p.rating.count > 0 ? { aggregateRating: { "@type": "AggregateRating", ratingValue: p.rating.value, reviewCount: p.rating.count, bestRating: "5", worstRating: "1" } } : {}),
  speakable: SPEAKABLE,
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

// ── Blog / content ──────────────────────────────────────────────────────────

export interface ArticleSchemaInput {
  title: string; description?: string | null; image?: string | null; url: string; publishedAt?: string | null; modifiedAt?: string | null;
  authorName?: string | null; publisherName: string; publisherLogo: string;
}
export const articleSchema = (a: ArticleSchemaInput) => jsonLdScript({
  ...ctx, "@type": "Article", headline: a.title.slice(0, 110), description: a.description ?? undefined, image: a.image ? [a.image] : undefined,
  datePublished: a.publishedAt ?? undefined, dateModified: a.modifiedAt ?? a.publishedAt ?? undefined,
  author: { "@type": "Person", name: a.authorName || a.publisherName },
  publisher: { "@type": "Organization", name: a.publisherName, logo: { "@type": "ImageObject", url: a.publisherLogo } },
  mainEntityOfPage: { "@type": "WebPage", "@id": a.url },
  speakable: { "@type": "SpeakableSpecification", cssSelector: [".article-title", ".article-lead"] },
}, "ld-article");

/** HowTo from an ordered list: one HowToStep per list item. */
export const howToSchema = (name: string, steps: string[]) => jsonLdScript({
  ...ctx, "@type": "HowTo", name, step: steps.map((text, i) => ({ "@type": "HowToStep", position: i + 1, text })),
}, "ld-howto");

export const blogListSchema = (posts: { title: string; url: string }[]) => jsonLdScript({
  ...ctx, "@type": "ItemList", name: "Blog & Guides", numberOfItems: posts.length,
  itemListElement: posts.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: p.url, name: p.title, item: { "@type": "BlogPosting", headline: p.title, url: p.url } })),
}, "ld-bloglist");

/** First ordered list's items from sanitized HTML (for HowTo). Null when there is no ordered list with 2+ steps. */
export function orderedListSteps(html: string): string[] | null {
  const m = /<ol[^>]*>([\s\S]*?)<\/ol>/i.exec(html);
  if (!m) return null;
  const items = [...(m[1] ?? "").matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((x) => (x[1] ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  return items.length >= 2 ? items : null;
}

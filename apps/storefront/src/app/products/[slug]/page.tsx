import type { Metadata } from "next";
import { notFound } from "next/navigation";
import sanitizeHtml from "sanitize-html";
import { ProductGrid } from "@/components/product/ProductGrid";
import { ProductImageGallery } from "@/components/product/ProductImageGallery";
import { ProductRecommendations } from "@/components/recommendations/ProductRecommendations";
import { ProductPurchase } from "@/components/product/ProductPurchase";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { getProduct, getRelated } from "@/lib/api/products";
import { toNumber } from "@/lib/format";
import { toCardProduct } from "@/lib/product-utils";
import { AdSlot } from "@/components/ads/AdSlot";
import { ProductReviews } from "@/components/reviews/ProductReviews";
import { FaqAccordion } from "@/components/product/FaqAccordion";
import { getSeoSettings } from "@/lib/api/seo";
import { buildMetadata } from "@/lib/seo";
import { faqSchema, parseFaq, productSchema } from "@/lib/structured-data";
import { getProductSections } from "@/lib/api/product-sections";
import { SectionNav, SectionRenderer } from "@/components/blocks/BlockRenderer";

export const revalidate = 60;

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const { data: p } = await getProduct(params.slug);
  if (!p) return { title: "Product not found", robots: { index: false } };
  const seo = await getSeoSettings();
  const url = `${seo["general.storefront_url"]}/products/${p.slug}`;
  return buildMetadata({
    title: p.metaTitle || p.name,
    description: p.metaDescription || (p.description ? p.description.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160) : p.shortDescription ?? undefined),
    image: p.ogImage || p.images[0]?.url,
    url: p.canonicalUrl || url,
    type: "product",
    settings: seo,
  });
}

export default async function ProductPage({ params }: { params: { slug: string } }) {
  const { data: p, error } = await getProduct(params.slug);
  if (!p) {
    if (error?.status === 404) notFound();
    throw new Error(error?.message ?? "Could not load product");
  }
  const [related, sections] = await Promise.all([
    getRelated(p.slug).then((r) => r.data ?? []),
    getProductSections(p.id),
  ]);
  const cat = p.categories[0];
  const html = p.description ? sanitizeHtml(p.description, { allowedTags: sanitizeHtml.defaults.allowedTags.concat(["h2", "h3"]) }) : "";

  const seo = await getSeoSettings();
  const url = `${seo["general.storefront_url"]}/products/${p.slug}`;
  const faq = parseFaq(p.faqItems);

  // Also extract FAQ items from faqList/accordion blocks in sections
  const sectionFaq = sections.flatMap((s) =>
    (s.blocks as Array<{ type: string; props: { items?: Array<{ question: string; answer: string }> } }>)
      .filter((b) => b.type === "faqList" || b.type === "accordion")
      .flatMap((b) => b.props.items ?? [])
  );
  const allFaq = [...faq, ...sectionFaq];

  const inStockVariants = p.variants.filter((v) => v.inStock);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      {productSchema({ name: p.name, description: p.shortDescription ?? p.metaDescription, images: p.images.map((i) => i.url), sku: p.variants[0]?.sku, minPrice: p.minPrice === null ? null : toNumber(p.minPrice), maxPrice: p.maxPrice === null ? null : toNumber(p.maxPrice), offerCount: p.variants.length, inStock: inStockVariants.length > 0, rating: p.averageRating != null && (p.reviewCount ?? 0) > 0 ? { value: p.averageRating, count: p.reviewCount ?? 0 } : null }, url)}
      {allFaq.length > 0 && faqSchema(allFaq)}
      <Breadcrumb items={[{ label: "Home", href: "/" }, ...(cat ? [{ label: cat.name, href: `/shop/${cat.slug}` }] : [{ label: "Products", href: "/products" }]), { label: p.name }]} />
      <div className="mt-6 grid gap-8 lg:grid-cols-2 lg:gap-12">
        <ProductImageGallery images={p.images} name={p.name} />
        <div className="space-y-5">
          <h1 className="product-title font-display text-3xl font-extrabold text-secondary">{p.name}</h1>
          {p.shortDescription && <p className="product-description-lead text-zinc-600">{p.shortDescription}</p>}
          <ProductPurchase product={p} />
        </div>
      </div>

      {/* In-page section nav (shows only when ≥2 sections have anchor slugs) */}
      {sections.length > 0 && <SectionNav sections={sections} />}

      {/* Dynamic content sections */}
      {sections.map((section) => (
        <SectionRenderer key={section.id} section={section} />
      ))}

      {/* TODO: Ingredients / Nutrition facts and How to use have no data source in the API yet; only the description is shown. */}
      {html && (
        <section className="mt-12 max-w-3xl" aria-labelledby="desc-h">
          <h2 id="desc-h" className="font-display text-xl font-bold text-secondary">Description</h2>
          <div className="prose prose-zinc mt-3 max-w-none text-zinc-700 [&_h2]:mt-4 [&_h2]:font-bold [&_h3]:mt-3 [&_h3]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_p]:mt-3" dangerouslySetInnerHTML={{ __html: html }} />
        </section>
      )}
      <AdSlot placement="pdp" categoryIds={p.categories.map((c) => c.id)} className="mt-10 max-w-3xl" />
      <FaqAccordion items={faq} />
      <ProductReviews productId={p.id} />
      <ProductRecommendations title="Customers Also Bought" endpoint={`/products/${p.id}/bought-together`} sourceContext="pdp" />
      <ProductRecommendations title="You May Also Like" endpoint={`/products/${p.id}/similar`} sourceContext="pdp"
        fallback={related.length > 0 ? ( // the catalogue's static "related" list, until recommendation scores exist
          <section className="mt-14" aria-labelledby="rel-h">
            <h2 id="rel-h" className="mb-5 font-display text-2xl font-bold text-secondary">You may also like</h2>
            <ProductGrid products={related.slice(0, 4).map(toCardProduct)} priorityCount={0} />
          </section>
        ) : null} />
    </div>
  );
}

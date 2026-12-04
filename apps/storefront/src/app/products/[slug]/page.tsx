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
import { SITE_URL } from "@/lib/site";

export const revalidate = 60;

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const { data: p } = await getProduct(params.slug);
  if (!p) return { title: "Product not found", robots: { index: false } };
  const title = p.metaTitle ?? p.name;
  const description = p.metaDescription ?? p.shortDescription ?? undefined;
  const img = p.images[0]?.url;
  return {
    title,
    description,
    alternates: { canonical: `/products/${p.slug}` },
    openGraph: { type: "website", title, description, url: `${SITE_URL}/products/${p.slug}`, images: img ? [{ url: img }] : undefined },
    twitter: { card: "summary_large_image", title, description, images: img ? [img] : undefined },
  };
}

export default async function ProductPage({ params }: { params: { slug: string } }) {
  const { data: p, error } = await getProduct(params.slug);
  if (!p) {
    if (error?.status === 404) notFound();
    throw new Error(error?.message ?? "Could not load product");
  }
  const related = (await getRelated(p.slug)).data ?? [];
  const cat = p.categories[0];
  const html = p.description ? sanitizeHtml(p.description, { allowedTags: sanitizeHtml.defaults.allowedTags.concat(["h2", "h3"]) }) : "";

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    description: p.shortDescription ?? undefined,
    image: p.images.map((i) => i.url),
    sku: p.variants[0]?.sku,
    brand: { "@type": "Brand", name: "NutroPact" },
    offers: p.variants.map((v) => ({
      "@type": "Offer",
      url: `${SITE_URL}/products/${p.slug}`,
      price: toNumber(v.price).toFixed(2),
      priceCurrency: "INR",
      sku: v.sku,
      availability: v.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    })),
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <Breadcrumb items={[{ label: "Home", href: "/" }, ...(cat ? [{ label: cat.name, href: `/category/${cat.slug}` }] : [{ label: "Products", href: "/products" }]), { label: p.name }]} />
      <div className="mt-6 grid gap-8 lg:grid-cols-2 lg:gap-12">
        <ProductImageGallery images={p.images} name={p.name} />
        <div className="space-y-5">
          <h1 className="font-display text-3xl font-extrabold text-secondary">{p.name}</h1>
          {p.shortDescription && <p className="text-zinc-600">{p.shortDescription}</p>}
          <ProductPurchase product={p} />
        </div>
      </div>

      {/* TODO: Ingredients / Nutrition facts and How to use have no data source in the API yet; only the description is shown. */}
      {html && (
        <section className="mt-12 max-w-3xl" aria-labelledby="desc-h">
          <h2 id="desc-h" className="font-display text-xl font-bold text-secondary">Description</h2>
          <div className="prose prose-zinc mt-3 max-w-none text-zinc-700 [&_h2]:mt-4 [&_h2]:font-bold [&_h3]:mt-3 [&_h3]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_p]:mt-3" dangerouslySetInnerHTML={{ __html: html }} />
        </section>
      )}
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

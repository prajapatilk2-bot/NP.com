import type { Block } from "@nutropact/blocks";
import type { Metadata } from "next";
import Link from "next/link";
import { AdSlot } from "@/components/ads/AdSlot";
import { CategoryTiles } from "@/components/home/CategoryTiles";
import { PersonalHeroBanner } from "@/components/home/PersonalHeroBanner";
import { TestimonialsCarousel } from "@/components/testimonials/TestimonialsCarousel";
import { ProductRecommendations } from "@/components/recommendations/ProductRecommendations";
import { ProductGrid } from "@/components/product/ProductGrid";
import { SectionRenderer } from "@/components/blocks/BlockRenderer";
import { getCategories } from "@/lib/api/categories";
import { getHomepage } from "@/lib/api/cms";
import { getProducts } from "@/lib/api/products";
import { toCardProduct, type CardProduct } from "@/lib/product-utils";
import { getSeoSettings } from "@/lib/api/seo";
import { buildMetadata } from "@/lib/seo";
import { organizationSchema, websiteSchema } from "@/lib/structured-data";
import { toNumber } from "@/lib/format";

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  const [{ data }, seo] = await Promise.all([getHomepage(), getSeoSettings()]);
  return buildMetadata({
    title: data?.page?.metaTitle ?? seo["seo.site_tagline"],
    description: data?.page?.metaDescription ?? seo["seo.default_meta_description"],
    url: seo["general.storefront_url"],
    settings: seo,
  });
}

export default async function HomePage() {
  // Each section degrades independently: an API failure just hides that section.
  const [home, featured, cats, seo] = await Promise.all([getHomepage(), getProducts({ isFeatured: true, limit: 8 }), getCategories(), getSeoSettings()]);
  let products: CardProduct[] = (featured.data?.data ?? []).map(toCardProduct);
  if (products.length === 0 && home.data) {
    products = home.data.featuredProducts.map((f) => ({
      id: f.id, slug: f.slug, name: f.name,
      image: f.images[0] ? { url: f.images[0].url, alt: f.images[0].altText ?? f.name } : null,
      price: f.price === null ? null : toNumber(f.price), comparePrice: f.comparePrice === null ? null : toNumber(f.comparePrice),
      priceFrom: false, inStock: true, isFeatured: true, isNew: false, singleVariantId: null,
    }));
  }
  const categories = (cats.data ?? []).filter((c) => !c.parentId);
  const sections = home.data?.sections ?? [];
  const media: Record<string, any> = home.data?.media ?? {};

  return (
    <>
      {organizationSchema(seo)}
      {websiteSchema(seo)}
      {sections.length > 0 ? (
        <SectionRenderer section={{ id: "homepage", title: home.data?.page?.title ?? "Home", sortOrder: 0, visibleOn: { mobile: true, tablet: true, desktop: true }, layout: "full", blocks: sections as Block[], media }} />
      ) : (
        <>
          <PersonalHeroBanner initial={home.data?.banners[0] ?? null} />
          <AdSlot placement="homepage" mode="inline" maxAds={2} className="mx-auto max-w-7xl px-4 pt-6 sm:px-6" />
          <AdSlot placement="homepage" mode="popup" maxAds={1} />
          <ProductRecommendations title="For You" endpoint="/recommendations/for-you" sourceContext="homepage" />
          <ProductRecommendations title="Trending Now" endpoint="/recommendations/trending" sourceContext="homepage" />
          <CategoryTiles categories={categories} />
          <TestimonialsCarousel />
          {products.length > 0 && (
            <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6" aria-labelledby="feat-h">
              <div className="mb-6 flex items-end justify-between">
                <h2 id="feat-h" className="font-display text-2xl font-bold text-secondary">Featured products</h2>
                <Link href="/products" className="text-sm font-semibold text-primary hover:underline">View all →</Link>
              </div>
              <ProductGrid products={products} />
            </section>
          )}
        </>
      )}
    </>
  );
}

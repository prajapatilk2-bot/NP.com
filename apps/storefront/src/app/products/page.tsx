import type { Metadata } from "next";
import { CatalogView } from "@/components/product/CatalogView";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { getSeoSettings } from "@/lib/api/seo";
import { buildMetadata } from "@/lib/seo";
import { itemListSchema } from "@/lib/structured-data";
import { SITE_URL } from "@/lib/site";
import { loadCatalog, parseCatalogParams } from "@/lib/catalog";

export const revalidate = 60;
type SP = Record<string, string | string[] | undefined>;

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const page = parseCatalogParams(searchParams).page;
  const seo = await getSeoSettings();
  return buildMetadata({
    title: page > 1 ? `All Products — Page ${page}` : "All Products",
    description: "Browse all NutroPact sports nutrition products.",
    url: `${seo["general.storefront_url"]}/products`,
    settings: seo,
  });
}

export default async function ProductsPage({ searchParams }: { searchParams: SP }) {
  const params = parseCatalogParams(searchParams);
  const { result, error } = await loadCatalog(params);
  const q = new URLSearchParams();
  if (params.sort !== "newest") q.set("sort", params.sort);
  if (params.minPrice) q.set("minPrice", String(params.minPrice));
  if (params.maxPrice) q.set("maxPrice", String(params.maxPrice));
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      {result && itemListSchema("All Products", result.data.slice(0, 10).map((x) => ({ url: `${SITE_URL}/products/${x.slug}` })))}
      <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "All Products" }]} />
      <h1 className="mb-6 mt-4 font-display text-3xl font-extrabold text-secondary">All Products</h1>
      <CatalogView result={result} error={error} basePath="/products" query={q} />
    </div>
  );
}

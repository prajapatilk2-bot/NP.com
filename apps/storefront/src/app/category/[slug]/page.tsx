import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CatalogView } from "@/components/product/CatalogView";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { getCategory } from "@/lib/api/categories";
import { loadCatalog, parseCatalogParams } from "@/lib/catalog";
import { SITE_URL } from "@/lib/site";

export const revalidate = 60;
type SP = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const { data } = await getCategory(params.slug);
  if (!data) return { title: "Category not found", robots: { index: false } };
  const c = data.category;
  return {
    title: c.metaTitle ?? c.name,
    description: c.metaDescription ?? c.description ?? `Shop ${c.name} at NutroPact.`,
    alternates: { canonical: `/category/${c.slug}` },
  };
}

export default async function CategoryPage({ params, searchParams }: { params: { slug: string }; searchParams: SP }) {
  const { data, error } = await getCategory(params.slug);
  if (!data) {
    if (error?.status === 404) notFound();
    throw new Error(error?.message ?? "Could not load category");
  }
  const { category, breadcrumbs } = data;
  const p = parseCatalogParams(searchParams);
  // /categories/:slug is unfiltered, so products are loaded through /products?categoryId= (supports filters).
  const { result, error: listError } = await loadCatalog({ ...p, categoryId: category.id });
  const q = new URLSearchParams();
  if (p.sort !== "newest") q.set("sort", p.sort);
  if (p.minPrice) q.set("minPrice", String(p.minPrice));
  if (p.maxPrice) q.set("maxPrice", String(p.maxPrice));

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: category.name,
    url: `${SITE_URL}/category/${category.slug}`,
    description: category.description ?? undefined,
    breadcrumb: {
      "@type": "BreadcrumbList",
      itemListElement: [{ name: "Home", url: SITE_URL }, ...breadcrumbs.map((b) => ({ name: b.name, url: `${SITE_URL}/category/${b.slug}` }))].map((b, i) => ({ "@type": "ListItem", position: i + 1, name: b.name, item: b.url })),
    },
  };
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <Breadcrumb items={[{ label: "Home", href: "/" }, ...breadcrumbs.map((b, i) => ({ label: b.name, href: i < breadcrumbs.length - 1 ? `/category/${b.slug}` : undefined }))]} />
      <h1 className="mt-4 font-display text-3xl font-extrabold text-secondary">{category.name}</h1>
      {category.description && <p className="mb-6 mt-2 max-w-2xl text-zinc-600">{category.description}</p>}
      <div className="mt-6"><CatalogView result={result} error={listError} basePath={`/category/${category.slug}`} query={q} /></div>
    </div>
  );
}

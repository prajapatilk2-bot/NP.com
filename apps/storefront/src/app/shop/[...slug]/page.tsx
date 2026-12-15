import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdSlot } from "@/components/ads/AdSlot";
import { FaqAccordion } from "@/components/product/FaqAccordion";
import { CatalogView } from "@/components/product/CatalogView";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { getCategory } from "@/lib/api/categories";
import { loadCatalog, parseCatalogParams } from "@/lib/catalog";
import { getSeoSettings } from "@/lib/api/seo";
import { buildMetadata } from "@/lib/seo";
import { itemListSchema, faqSchema, parseFaq } from "@/lib/structured-data";
import { SITE_URL } from "@/lib/site";

// Always render on demand so a category created in admin is immediately accessible
// without waiting for the 60-second ISR window to expire.
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: { params: { slug: string[] } }): Promise<Metadata> {
  const lookupSlug = params.slug.at(-1);
  if (!lookupSlug) return { title: "Category not found", robots: { index: false } };
  const { data } = await getCategory(lookupSlug);
  if (!data) return { title: "Category not found", robots: { index: false } };
  const c = data.category;
  const seo = await getSeoSettings();
  const canonicalPath = data.breadcrumbs.map((b) => b.slug).join("/");
  return buildMetadata({
    title: c.metaTitle || c.name,
    description: c.metaDescription || `Shop ${c.name} at NutroPact.`,
    image: c.ogImage || c.imageUrl || undefined,
    url: `${SITE_URL}/shop/${canonicalPath}`,
    settings: seo,
  });
}

export default async function ShopCategoryPage({ params, searchParams }: { params: { slug: string[] }; searchParams: SP }) {
  // Resolve by the terminal (most-specific) slug — slugs are globally unique in the DB.
  const lookupSlug = params.slug.at(-1);
  if (!lookupSlug) notFound();
  const { data, error } = await getCategory(lookupSlug);

  if (!data) {
    // Inactive category or genuinely nonexistent → real 404.
    if (error?.status === 404) notFound();
    throw new Error(error?.message ?? "Could not load category");
  }

  const { category, breadcrumbs } = data;

  // Canonical redirect: if the URL path doesn't match the breadcrumb trail, redirect to the
  // correct nested URL. e.g. /shop/proteins when "Proteins" is under "Supplements" →
  // redirect to /shop/supplements/proteins.
  const canonicalSegments = breadcrumbs.map((b) => b.slug);
  if (params.slug.join("/") !== canonicalSegments.join("/")) {
    redirect(`/shop/${canonicalSegments.join("/")}`);

  }

  const p = parseCatalogParams(searchParams);
  const { result, error: listError } = await loadCatalog({ ...p, categoryId: category.id });
  const q = new URLSearchParams();
  if (p.sort !== "newest") q.set("sort", p.sort);
  if (p.minPrice) q.set("minPrice", String(p.minPrice));
  if (p.maxPrice) q.set("maxPrice", String(p.maxPrice));

  const faq = parseFaq(category.faqItems);
  const canonicalPath = canonicalSegments.join("/");
  const canonicalUrl = `${SITE_URL}/shop/${canonicalPath}`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: category.name,
    url: canonicalUrl,
    description: category.description ?? undefined,
    breadcrumb: {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
        ...breadcrumbs.map((b, i) => ({
          "@type": "ListItem",
          position: i + 2,
          name: b.name,
          item: `${SITE_URL}/shop/${canonicalSegments.slice(0, i + 1).join("/")}`,
        })),
      ],
    },
  };

  type Child = { id: string; slug: string; name: string; imageUrl?: string | null };
  const children = (category.children ?? []) as Child[];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      {result && itemListSchema(category.name, result.data.slice(0, 10).map((x) => ({ url: `${SITE_URL}/products/${x.slug}` })))}
      {faq.length > 0 && faqSchema(faq)}

      <Breadcrumb
        items={[
          { label: "Home", href: "/" },
          ...breadcrumbs.map((b, i) => ({
            label: b.name,
            href: i < breadcrumbs.length - 1 ? `/shop/${canonicalSegments.slice(0, i + 1).join("/")}` : undefined,
          })),
        ]}
      />

      <h1 className="mt-4 font-display text-3xl font-extrabold text-secondary">{category.name}</h1>
      {category.description && <p className="mb-4 mt-2 max-w-2xl text-zinc-600">{category.description}</p>}

      <AdSlot placement="category" categoryIds={[category.id]} maxAds={1} className="mb-6" />

      {/* Sub-category tiles — shown when this is a parent category */}
      {children.length > 0 && (
        <section aria-labelledby="subcats-heading" className="mb-10">
          <h2 id="subcats-heading" className="mb-4 font-display text-xl font-semibold text-secondary">Browse sub-categories</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {children.map((child) => (
              <Link
                key={child.id}
                href={`/shop/${[...canonicalSegments, child.slug].join("/")}`}
                className="group flex flex-col items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white p-4 text-center transition-shadow hover:border-primary hover:shadow-sm"
              >
                {child.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={child.imageUrl} alt="" className="h-12 w-12 rounded-lg object-cover" loading="lazy" aria-hidden />
                )}
                <span className="font-semibold text-secondary group-hover:text-primary">{child.name}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <CatalogView result={result} error={listError} basePath={`/shop/${canonicalPath}`} query={q} />
      <FaqAccordion items={faq} />
    </div>
  );
}

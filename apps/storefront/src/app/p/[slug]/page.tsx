import type { Block } from "@nutropact/blocks";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicPage } from "@/lib/api/cms";
import { getSeoSettings } from "@/lib/api/seo";
import { buildMetadata } from "@/lib/seo";
import { organizationSchema, websiteSchema, faqSchema } from "@/lib/structured-data";
import { SectionRenderer } from "@/components/blocks/BlockRenderer";

export const revalidate = 0;
// Always fetch fresh so a page's published/unpublished state (and edits) are reflected immediately;
// there is no 60-second stale 404 cache. On-demand revalidation (revalidateTag) can be wired in later.
export const dynamic = "force-dynamic";

function faqItemsFromBlocks(blocks: unknown[]): { question: string; answer: string }[] {
  const items: { question: string; answer: string }[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (o.type === "faqList" || o.type === "accordion") {
        const props = (o.props ?? {}) as Record<string, unknown>;
        const arr = props.items ?? [];
        if (Array.isArray(arr)) {
          arr.forEach((it: unknown) => {
            const ii = it as Record<string, unknown>;
            if (typeof ii.question === "string" && typeof ii.answer === "string") items.push({ question: ii.question, answer: ii.answer });
          });
        }
      }
      for (const x of Object.values(o)) walk(x);
    }
  };
  walk(blocks);
  return items;
}

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const seo = await getSeoSettings();
  const { data: page, error } = await getPublicPage(params.slug).then((r) => ({ data: r.data, error: r.error } as any));
  if (!page || error?.status === 404) {
    return { title: "Page not found", robots: { index: false, follow: false } };
  }
  const url = `${seo["general.storefront_url"]}/p/${page.slug}`;
  return buildMetadata({
    title: page.seoTitle || page.metaTitle || page.title,
    description: page.seoDescription || page.metaDescription || undefined,
    url,
    noIndex: page.noindex === true,
    settings: seo as any,
  });
}

export default async function Page({ params }: { params: { slug: string } }) {
  const seo = await getSeoSettings();
  const { data: page, error } = await getPublicPage(params.slug).then((r) => ({ data: r.data, error: r.error } as any));
  if (!page || error?.status === 404) notFound();

  const url = `${seo["general.storefront_url"]}/p/${page.slug}`;
  const blocks: unknown[] = (page.blocks ?? []).length > 0 ? page.blocks : (page.sections ?? []);
  const media: Record<string, any> = page.media ?? {};
  const faq = faqItemsFromBlocks(blocks);

  const isContained = page.layout !== "full-width";
  const container = isContained ? "mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:py-12" : "px-4 py-8 sm:px-6 lg:py-12";

  return (
    <div className={container}>
      {organizationSchema(seo as any)}
      {websiteSchema(seo as any)}
      <main aria-labelledby="page-heading">
        {faq.length > 0 && faqSchema(faq)}
        <h1 id="page-heading" className="font-display text-3xl font-extrabold text-secondary mb-2">{page.title}</h1>
        {page.seoDescription && <p className="mb-6 text-zinc-600">{page.seoDescription}</p>}
        <section className="space-y-8" aria-labelledby="page-heading">
          <SectionRenderer section={{ id: "page", title: page.title, sortOrder: 0, visibleOn: { mobile: true, tablet: true, desktop: true }, layout: "full", blocks: blocks as Block[], media }} />
        </section>
      </main>
    </div>
  );
}

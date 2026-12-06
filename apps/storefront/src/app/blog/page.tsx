import { BookOpen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BlogCard } from "@/components/blog/BlogCard";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { EmptyState } from "@/components/ui/EmptyState";
import { Pagination } from "@/components/ui/Pagination";
import { getBlogPosts } from "@/lib/api/marketing";
import { getSeoSettings } from "@/lib/api/seo";
import { buildMetadata } from "@/lib/seo";
import { blogListSchema } from "@/lib/structured-data";

export const revalidate = 120;
const PAGE_SIZE = 9;

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getSeoSettings();
  return { ...buildMetadata({ title: "Blog", description: "Guides on sports nutrition, supplement use, training and wellness from NutroPact.", url: `${seo["general.storefront_url"]}/blog`, settings: seo }), title: { absolute: "Blog | NutroPact" } };
}

export default async function BlogPage({ searchParams }: { searchParams: { page?: string; tag?: string } }) {
  const page = Math.max(1, Number.parseInt(searchParams.page ?? "1", 10) || 1);
  const tag = searchParams.tag?.slice(0, 60);
  const seo = await getSeoSettings();
  const { data } = await getBlogPosts({ page, limit: PAGE_SIZE, tag });
  const posts = data?.data ?? [];
  const base = seo["general.storefront_url"];
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      {posts.length > 0 && blogListSchema(posts.map((p) => ({ title: p.title, url: `${base}/blog/${p.slug}` })))}
      <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Blog" }]} />
      <h1 className="mt-6 font-display text-3xl font-extrabold text-secondary">Blog &amp; Guides</h1>
      <p className="mt-2 max-w-2xl text-zinc-600">Practical guides on sports nutrition, supplements, training and wellness.</p>
      {tag && <p className="mt-3 text-sm text-zinc-600">Tagged <b>{tag}</b> · <Link href="/blog" className="text-primary hover:underline">clear</Link></p>}
      {posts.length === 0 ? (
        <div className="mt-10"><EmptyState icon={BookOpen} heading="No articles yet" subtext="We're writing our first guides — check back soon." /></div>
      ) : (
        <>
          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{posts.map((p) => <BlogCard key={p.id} post={p} />)}</div>
          <div className="mt-10"><Pagination page={page} totalPages={data?.totalPages ?? 1} hrefFor={(n) => `/blog?${new URLSearchParams({ ...(tag ? { tag } : {}), page: String(n) })}`} /></div>
        </>
      )}
    </div>
  );
}

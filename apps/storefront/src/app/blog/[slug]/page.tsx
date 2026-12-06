import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import DOMPurify from "isomorphic-dompurify";
import { BlogCard, formatPostDate } from "@/components/blog/BlogCard";
import { FaqAccordion } from "@/components/product/FaqAccordion";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { SafeImage } from "@/components/ui/SafeImage";
import { getBlogPost, getBlogPosts } from "@/lib/api/marketing";
import { getSeoSettings } from "@/lib/api/seo";
import { buildMetadata } from "@/lib/seo";
import { articleSchema, faqSchema, howToSchema, orderedListSteps, parseFaq } from "@/lib/structured-data";

export const revalidate = 120;

/** Defence in depth: the API sanitises at write time, we sanitise again at render time (DOMPurify). */
const clean = (html: string) => {
  DOMPurify.removeHook("afterSanitizeAttributes");
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A") { node.setAttribute("rel", "noopener noreferrer"); }
  });
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ["p", "br", "strong", "em", "u", "s", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "code", "a", "img", "figure", "figcaption", "table", "thead", "tbody", "tr", "th", "td", "hr", "span", "div"],
    ALLOWED_ATTR: ["href", "src", "alt", "title", "class", "target", "rel", "width", "height"],
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|\/|#)/i,
  });
};

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const { data: post } = await getBlogPost(params.slug);
  if (!post) return { title: "Article not found", robots: { index: false } };
  const seo = await getSeoSettings();
  return buildMetadata({ title: post.metaTitle || post.title, description: post.metaDescription || post.excerpt || undefined, image: post.coverImage ?? undefined, url: `${seo["general.storefront_url"]}/blog/${post.slug}`, settings: seo });
}

export default async function BlogPostPage({ params }: { params: { slug: string } }) {
  const { data: post, error } = await getBlogPost(params.slug);
  if (!post) {
    if (error?.status === 404) notFound();
    throw new Error(error?.message ?? "Could not load article");
  }
  const seo = await getSeoSettings();
  const base = seo["general.storefront_url"];
  const url = `${base}/blog/${post.slug}`;
  const html = clean(post.contentHtml ?? "");
  const faq = parseFaq(post.faqItems);
  const howTo = /how-to/i.test(post.slug) || post.tags.some((t) => ["guide", "how-to"].includes(t.toLowerCase())) ? orderedListSteps(html) : null;
  const related = post.tags.length
    ? ((await getBlogPosts({ tag: post.tags[0], limit: 4 })).data?.data ?? []).filter((p) => p.id !== post.id).slice(0, 3)
    : [];

  return (
    <article className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      {articleSchema({ title: post.title, description: post.metaDescription || post.excerpt, image: post.coverImage, url, publishedAt: post.publishedAt, modifiedAt: post.updatedAt, authorName: post.authorName, publisherName: seo["general.company_name"] || "NutroPact", publisherLogo: `${base}/logo.png` })}
      {faq.length > 0 && faqSchema(faq)}
      {howTo && howToSchema(post.title, howTo)}
      <Breadcrumb items={[{ label: "Home", href: "/" }, { label: "Blog", href: "/blog" }, { label: post.title }]} />
      {post.coverImage && <SafeImage src={post.coverImage} alt={post.title} width={1200} height={630} priority className="mt-6 aspect-[1200/630] w-full rounded-2xl object-cover" />}
      <h1 className="article-title mt-6 font-display text-3xl font-extrabold text-secondary sm:text-4xl">{post.title}</h1>
      <div className="mt-3 flex items-center gap-3 text-sm text-zinc-500">
        {post.authorAvatarUrl && <SafeImage src={post.authorAvatarUrl} alt="" width={32} height={32} className="h-8 w-8 rounded-full object-cover" />}
        <p>{[post.authorName, formatPostDate(post.publishedAt), post.readTimeMinutes ? `${post.readTimeMinutes} min read` : ""].filter(Boolean).join(" · ")}</p>
      </div>
      {post.excerpt && <p className="article-lead mt-4 text-lg text-zinc-600">{post.excerpt}</p>}
      <div className="mt-6 text-zinc-700 [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-4 [&_blockquote]:border-zinc-200 [&_blockquote]:pl-4 [&_code]:rounded [&_code]:bg-zinc-100 [&_code]:px-1 [&_h1]:mt-8 [&_h1]:font-display [&_h1]:text-2xl [&_h1]:font-bold [&_h2]:mt-8 [&_h2]:font-display [&_h2]:text-2xl [&_h2]:font-bold [&_h3]:mt-6 [&_h3]:font-display [&_h3]:text-xl [&_h3]:font-bold [&_hr]:my-8 [&_img]:my-4 [&_img]:rounded-xl [&_li]:mt-1 [&_ol]:ml-6 [&_ol]:list-decimal [&_p]:mt-4 [&_p]:leading-7 [&_pre]:mt-4 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-zinc-900 [&_pre]:p-4 [&_pre]:text-zinc-100 [&_table]:my-4 [&_table]:w-full [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:bg-zinc-50 [&_th]:p-2 [&_ul]:ml-6 [&_ul]:list-disc"
        dangerouslySetInnerHTML={{ __html: html }} />
      {post.tags.length > 0 && <p className="mt-8 flex flex-wrap gap-2">{post.tags.map((t) => <Link key={t} href={`/blog?tag=${encodeURIComponent(t)}`} className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-600 hover:bg-primary/10 hover:text-primary">{t}</Link>)}</p>}
      <FaqAccordion items={faq} />
      {related.length > 0 && (
        <section className="mt-14" aria-labelledby="related-h">
          <h2 id="related-h" className="mb-5 font-display text-2xl font-bold text-secondary">Related articles</h2>
          <div className="grid gap-6 sm:grid-cols-3">{related.map((p) => <BlogCard key={p.id} post={p} />)}</div>
        </section>
      )}
    </article>
  );
}

import Link from "next/link";
import { SafeImage } from "@/components/ui/SafeImage";
import type { BlogListItem } from "@/lib/api/marketing";

export const formatPostDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");

export function BlogCard({ post }: { post: BlogListItem }) {
  return (
    <article className="card group flex flex-col overflow-hidden">
      <Link href={`/blog/${post.slug}`} className="block" aria-label={post.title}>
        <SafeImage src={post.coverImage} alt={post.title} width={640} height={360} className="aspect-video w-full object-cover transition-transform group-hover:scale-[1.02]" />
      </Link>
      <div className="flex flex-1 flex-col p-4">
        {post.tags[0] && <span className="mb-1 text-xs font-semibold uppercase tracking-wide text-primary">{post.tags[0]}</span>}
        <h2 className="font-display text-lg font-bold text-secondary"><Link href={`/blog/${post.slug}`} className="hover:text-primary">{post.title}</Link></h2>
        {post.excerpt && <p className="mt-2 line-clamp-3 text-sm text-zinc-600">{post.excerpt}</p>}
        <p className="mt-auto pt-3 text-xs text-zinc-500">{[post.authorName, formatPostDate(post.publishedAt), post.readTimeMinutes ? `${post.readTimeMinutes} min read` : ""].filter(Boolean).join(" · ")}</p>
      </div>
    </article>
  );
}

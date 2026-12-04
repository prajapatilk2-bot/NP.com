import type { ReactNode } from "react";
import { getPage } from "@/lib/api/cms";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import sanitizeHtml from "sanitize-html";

/**
 * Legal pages read their copy from the CMS (slug = page slug). When no CMS page exists a clearly-marked
 * placeholder is shown. TODO: legal copy must be written/approved and entered in the admin before launch.
 */
export async function LegalPage({ slug, title, fallback }: { slug: string; title: string; fallback?: ReactNode }) {
  const { data } = await getPage(slug);
  const body = (data?.sections as { content?: string; html?: string; body?: string }[] | undefined)?.map((s) => s.html ?? s.content ?? s.body ?? "").join("\n") ?? "";
  const html = body ? sanitizeHtml(body, { allowedTags: sanitizeHtml.defaults.allowedTags.concat(["h1", "h2", "h3"]) }) : "";
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <Breadcrumb items={[{ label: "Home", href: "/" }, { label: title }]} />
      <h1 className="mb-6 mt-4 font-display text-3xl font-extrabold text-secondary">{data?.title ?? title}</h1>
      {html ? (
        <div className="space-y-3 text-zinc-700 [&_h2]:mt-6 [&_h2]:text-xl [&_h2]:font-bold [&_li]:ml-5 [&_li]:list-disc" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-zinc-50 p-6 text-zinc-600">{fallback ?? "This policy is being finalised and will be published here shortly. For questions, please contact support."}</div>
      )}
    </div>
  );
}

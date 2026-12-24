import type { Block } from "@nutropact/blocks";
import { SectionRenderer } from "@/components/blocks/BlockRenderer";
import type { PublicCmsPage } from "@/types/api";

export const dynamic = "force-dynamic";

const BASE = (process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1").replace(/\/$/, "");

async function getPageByPreviewToken(token: string): Promise<PublicCmsPage | null> {
  try {
    const res = await fetch(`${BASE}/public/pages/preview/${encodeURIComponent(token)}`, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as PublicCmsPage;
  } catch {
    return null;
  }
}

export default async function PagePreviewPage({ params }: { params: { token: string } }) {
  // Next hands dynamic params over still percent-encoded; decode once so the fetch below doesn't double-encode.
  let token = params.token;
  try { token = decodeURIComponent(token); } catch { /* malformed escape: let the API reject it */ }
  const page = await getPageByPreviewToken(token);

  if (!page) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-50">
        <p className="rounded-xl bg-white px-6 py-4 text-sm text-zinc-500 shadow">
          Preview token is invalid or has expired. Refresh the preview in the admin.
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white">
      <div className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-amber-400 px-4 py-1.5 text-xs font-semibold text-amber-900">
        <span>⚠ Draft preview — not visible to customers</span>
      </div>
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:py-12">
        <h1 className="font-display text-3xl font-extrabold text-secondary mb-2">{page.title}</h1>
        <SectionRenderer section={{ id: "preview", title: page.title, sortOrder: 0, visibleOn: { mobile: true, tablet: true, desktop: true }, layout: "full", blocks: (page.blocks ?? []) as Block[], media: page.media ?? {} }} />
      </div>
    </div>
  );
}

import { SectionRenderer } from "@/components/blocks/BlockRenderer";
import type { PublicSection } from "@/lib/api/product-sections";
import type { Block } from "@nutropact/blocks";

export const dynamic = "force-dynamic";

const BASE = (process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1").replace(/\/$/, "");

async function getSectionByPreviewToken(token: string): Promise<PublicSection | null> {
  try {
    const res = await fetch(`${BASE}/product-sections/preview/${encodeURIComponent(token)}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = await res.json() as {
      id: string; title: string; subtitle?: string | null; anchorSlug?: string | null;
      sortOrder: number; visibleOn: { mobile: boolean; tablet: boolean; desktop: boolean };
      bgColor?: string | null; layout: string; blocks: Block[];
    };
    return data;
  } catch {
    return null;
  }
}

export default async function SectionPreviewPage({ params }: { params: { token: string } }) {
  const section = await getSectionByPreviewToken(params.token);

  if (!section) {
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
      {/* Draft watermark */}
      <div className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-amber-400 px-4 py-1.5 text-xs font-semibold text-amber-900">
        <span>⚠ Draft preview — not visible to customers</span>
      </div>
      <SectionRenderer section={section} />
    </div>
  );
}

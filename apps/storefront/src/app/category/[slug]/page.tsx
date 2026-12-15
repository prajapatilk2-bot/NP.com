import { permanentRedirect } from "next/navigation";

// Legacy route — permanently redirected to /shop/[slug] for all inbound links.
export const dynamic = "force-dynamic";

export default function CategoryRedirectPage({ params }: { params: { slug: string } }) {
  permanentRedirect(`/shop/${params.slug}`);
}

import type { Metadata } from "next";
import { LegalPage } from "@/components/layout/LegalPage";
import { getPage } from "@/lib/api/cms";

export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const { data } = await getPage("refund-policy");
  return { title: data?.metaTitle ?? "Refund Policy", description: data?.metaDescription ?? undefined, alternates: { canonical: "/refund-policy" } };
}

export default function Page() {
  return <LegalPage slug="refund-policy" title="Refund Policy" />;
}

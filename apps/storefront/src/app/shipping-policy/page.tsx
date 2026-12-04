import type { Metadata } from "next";
import { LegalPage } from "@/components/layout/LegalPage";
import { getPage } from "@/lib/api/cms";

export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const { data } = await getPage("shipping-policy");
  return { title: data?.metaTitle ?? "Shipping Policy", description: data?.metaDescription ?? undefined, alternates: { canonical: "/shipping-policy" } };
}

export default function Page() {
  return <LegalPage slug="shipping-policy" title="Shipping Policy" />;
}

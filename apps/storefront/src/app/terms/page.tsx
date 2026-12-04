import type { Metadata } from "next";
import { LegalPage } from "@/components/layout/LegalPage";
import { getPage } from "@/lib/api/cms";

export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const { data } = await getPage("terms");
  return { title: data?.metaTitle ?? "Terms & Conditions", description: data?.metaDescription ?? undefined, alternates: { canonical: "/terms" } };
}

export default function Page() {
  return <LegalPage slug="terms" title="Terms & Conditions" />;
}

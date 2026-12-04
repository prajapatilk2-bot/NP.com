import type { Metadata } from "next";
import { LegalPage } from "@/components/layout/LegalPage";
import { getPage } from "@/lib/api/cms";

export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const { data } = await getPage("privacy");
  return { title: data?.metaTitle ?? "Privacy Policy", description: data?.metaDescription ?? undefined, alternates: { canonical: "/privacy" } };
}

export default function Page() {
  return <LegalPage slug="privacy" title="Privacy Policy" />;
}

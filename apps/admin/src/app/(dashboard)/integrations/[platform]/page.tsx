import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IntegrationForm } from "@/components/integrations/IntegrationForm";
import { platformDef } from "@/lib/api/integrations";

export const metadata: Metadata = { title: "Configure integration" };
export default function Page({ params }: { params: { platform: string } }) {
  if (!platformDef(params.platform)) notFound();
  return <IntegrationForm platform={params.platform} />;
}

import type { Metadata } from "next";
import { ProviderConfigure } from "@/components/shipping/ProviderConfigure";

export const metadata: Metadata = { title: "Configure provider" };
export default function Page({ params }: { params: { id: string } }) { return <ProviderConfigure id={params.id} />; }
